// Veredito de competitividade da rodada inteira: para cada produto da planilha,
// o preco que entrega a margem desejada cabe na faixa dos concorrentes mais
// vendidos?
//
// Calculado na LEITURA, nao persistido: margem e imposto sao parametros da tela,
// entao mexer neles nao invalida nada gravado. O custo dessa escolha e a latencia
// (uma cotacao oficial por produto), amortizada pelo cache de 10 min do meliFetch.

import { NextRequest, NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { missingDimensionCategories } from "@/lib/opportunities/category-dimensions";
import { contarLogistica, logisticaLabel } from "@/lib/opportunities/logistic-labels";
import {
  evaluateCompetitiveness,
  type BlockedReason,
  type CompetitivenessResult
} from "@/lib/opportunities/competitiveness";
import type { UiSellerReputation } from "@/lib/ml-pricing-context";

export const dynamic = "force-dynamic";

// Cotacoes em paralelo, mas nao todas: 100 produtos disparando de uma vez viram
// uma rajada contra a API do ML (o mesmo tipo de trafego que o PolicyAgent
// bloqueia). 5 mantem a rodada em tempo aceitavel sem parecer ataque.
const CONCORRENCIA = 5;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function numeroDaQuery(value: string | null, padrao: number, min: number, max: number) {
  const parsed = Number(String(value ?? "").replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return padrao;
  return parsed;
}

// Quem pode ver: qualquer usuario interno com acesso ao projeto (getCurrentProject
// ja valida dono/colaborador/admin). O cliente fica de fora - a varredura mostra
// custo de compra e margem, que e dado nosso, nao do pacote dele.
async function contexto(id: string) {
  const user = await getSessionUser();
  if (!user) return { erro: jsonError("Nao autenticado.", 401) };
  if (isCliente(user)) return { erro: jsonError("Sem acesso a competitividade.", 403) };

  const project = await getCurrentProject(user);
  if (!project) return { erro: jsonError("Selecione um projeto.", 400) };

  // SEM filtro por userId: a rodada e do PROJETO. Antes so quem importou o CSV
  // enxergava - o colega abria a mesma tela e via "estudo nao encontrado".
  const study = await prisma.sourcingBatch.findFirst({
    where: { id, projectId: project.id, studyType: { in: ["catalog_opportunity", "market_scan"] } },
    select: { id: true }
  });
  if (!study) return { erro: jsonError("Estudo nao encontrado neste projeto.", 404) };
  return { user, studyId: study.id };
}

// Leitura: devolve o ULTIMO veredito calculado, que fica gravado no batch. E o
// que faz o resultado ser da equipe e nao da aba - calcular custa uma cotacao
// oficial por produto.
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const ctx = await contexto(id);
  if ("erro" in ctx) return ctx.erro;

  const batch = await prisma.sourcingBatch.findUnique({
    where: { id: ctx.studyId },
    select: { competitivenessJson: true }
  });
  const guardado = batch?.competitivenessJson
    ? (JSON.parse(batch.competitivenessJson) as unknown)
    : null;
  return NextResponse.json({ ok: true, guardado });
}

// Recalculo: refaz tudo com os parametros da tela, transmite produto a produto e
// grava o resultado no fim.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const ctx = await contexto(id);
  if ("erro" in ctx) return ctx.erro;
  const user = ctx.user;

  const params = request.nextUrl.searchParams;
  const desiredMarginPercent = numeroDaQuery(params.get("margem"), 20, 0, 95);
  const taxPercent = numeroDaQuery(params.get("imposto"), 6, 0, 50);
  const extraFixedFee = numeroDaQuery(params.get("encargo"), 0, 0, 100_000);
  const sellerReputation = (params.get("reputacao") || "green") as UiSellerReputation;

  const study = await prisma.sourcingBatch.findUnique({
    // Serve os dois fluxos: o estudo de catalogo (amostra de 30, com cadeia de
    // evidencia) e a varredura de mercado (planilha nome+custo, em massa).
    where: { id: ctx.studyId },
    select: {
      id: true,
      name: true,
      items: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          inputName: true,
          sourceCode: true,
          cost: true,
          categoryId: true,
          categoryStatus: true,
          comparables: {
            orderBy: [{ position: "asc" }, { capturedAt: "desc" }, { id: "asc" }],
            select: {
              id: true, title: true, price: true, permalink: true, position: true,
              included: true, fullShipping: true, freeShipping: true, sponsored: true, sellerId: true, rawData: true
            }
          }
        }
      }
    }
  });
  if (!study) return jsonError("Estudo nao encontrado neste projeto.", 404);

  // NDJSON em vez de um JSON so: sao 162 cotacoes oficiais em fila, e esperar a
  // ultima pra pintar a primeira linha deixava a tela em branco por minutos. Cada
  // produto sai no fio assim que fica pronto; resumo e categorias sem dimensao
  // dependem do conjunto, entao vao na ultima linha.
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const linha = (evento: unknown) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(evento)}\n`));

      linha({
        tipo: "inicio",
        studyId: study.id,
        total: study.items.length,
        parametros: { desiredMarginPercent, taxPercent, extraFixedFee, sellerReputation }
      });

      const avaliacoes: CompetitivenessResult[] = [];
      const semDimensao: Array<string | null> = [];

      try {
        // A ORDEM da planilha vem daqui: mapWithConcurrency devolve o array na
        // ordem de entrada (os itens vem por createdAt asc). Um push dentro do
        // callback gravaria em ordem de CONCLUSAO, e a coluna "#" do CSV
        // apontaria para o SKU errado. O streaming continua saindo em ordem de
        // conclusao, isso e proposital.
        const produtos = await mapWithConcurrency(study.items, CONCORRENCIA, async (item) => {
          const avaliacao = await evaluateCompetitiveness({
            cost: item.cost,
            categoryId: item.categoryId,
            comparables: item.comparables,
            nomeDoProduto: item.inputName,
            desiredMarginPercent,
            taxPercent,
            extraFixedFee,
            sellerReputation
          });
          avaliacoes.push(avaliacao);
          if (avaliacao.blockedBy === "dimensao_nao_cadastrada") semDimensao.push(item.categoryId);
          const produto = paraTela(item, avaliacao);
          linha({ tipo: "produto", produto });
          return produto;
        });

        const fim = {
          resumo: contarPorVeredito(avaliacoes),
          // Categorias que travaram produtos por falta de cadastro de peso/dimensao -
          // a tela usa pra pedir o cadastro de uma vez em vez de produto a produto.
          categoriasSemDimensao: await missingDimensionCategories(semDimensao),
          calculadoEm: new Date().toISOString(),
          calculadoPor: user.name || user.email
        };
        // Grava ANTES de anunciar o fim: o cliente libera o download da planilha
        // ao ver o evento "fim", e entre um e outro o banco ainda serviria a
        // rodada ANTERIOR - outra margem, sem nada no arquivo dizendo qual.
        //
        // So a rodada COMPLETA e gravada: um erro no meio deixa o veredito
        // anterior de pe em vez de trocar por meia tabela.
        await prisma.sourcingBatch.update({
          where: { id: study.id },
          data: {
            competitivenessJson: JSON.stringify({
              ...fim,
              parametros: { desiredMarginPercent, taxPercent, extraFixedFee, sellerReputation },
              produtos
            })
          }
        });

        linha({ tipo: "fim", ...fim });
      } catch (error) {
        // Erro no meio do fio nao vira status HTTP (o 200 ja foi): vai como evento,
        // e a tela mostra o que ja chegou com a mensagem em cima.
        linha({ tipo: "erro", error: error instanceof Error ? error.message : "Falha ao calcular competitividade." });
      }

      controller.close();
    }
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      // Proxy que faz buffer engole o streaming e a tela volta a esperar tudo.
      "x-accel-buffering": "no"
    }
  });
}

type ItemDoEstudo = {
  id: string; inputName: string; sourceCode: string | null; cost: number | null;
  categoryId: string | null; categoryStatus: string | null;
};

function paraTela(item: ItemDoEstudo, avaliacao: CompetitivenessResult) {
  return {
      id: item.id,
      nome: item.inputName,
      codigo: item.sourceCode,
      custo: item.cost,
      categoryId: item.categoryId,
      categoryStatus: item.categoryStatus,
      veredito: avaliacao.verdict?.tier ?? null,
      bloqueio: avaliacao.blockedBy,
      bloqueioDetalhe: avaliacao.detalheBloqueio ?? null,
      // Os quatro cenarios vao inteiros pro cliente e pro JSON gravado: e deles
      // que a planilha sai, sem cotacao nova.
      cenarios: avaliacao.cenarios,
      // Qual cenario alimentou precoAlvo/veredito - a tela avisa quando nao e o base.
      cenarioUsado: avaliacao.cenarioUsado,
      precoAlvo: avaliacao.verdict?.targetPrice ?? null,
      // Faixa de mercado REAL, nao a do veredito: produto sem veredito (cotacao
      // indisponivel) tem concorrente capturado do mesmo jeito, e saia com
      // "Anuncios na faixa: 5" e minimo/mediana/maximo em branco.
      mercado: avaliacao.market.summary
        ? {
            min: avaliacao.market.summary.min,
            mediana: avaliacao.market.summary.median,
            max: avaliacao.market.summary.max
          }
        : null,
      faltaBaixar: avaliacao.verdict?.gapToMedian ?? null,
      faltaBaixarPercent: avaliacao.verdict?.gapPercent ?? null,
      motivos: avaliacao.verdict?.reasons ?? [],
      // A dimensao ASSUMIDA vai pra tela: o Filipe aceitou o risco de a categoria
      // vir errada, e a defesa combinada foi deixar isso visivel.
      dimensaoAssumida: avaliacao.dimensionUsed,
      anuncios: avaliacao.market.listings.map((l) => ({
        id: l.id,
        titulo: l.title,
        preco: l.price,
        permalink: l.permalink,
        vendedor: l.sellerId,
        full: l.fullShipping,
        vendas: l.sold ? { piso: l.sold.floor, aproximado: l.sold.approximate } : null,
        logistica: logisticaLabel(l.logisticType),
        foto: l.imageUrl,
        provavelPremium: l.provavelPremium,
        naoComparavel: l.naoComparavel,
        naFaixa: l.usedInBand
      })),
      semFaixaDeVendas: avaliacao.market.withoutSold,
      patrocinadosIgnorados: avaliacao.market.sponsoredIgnored,
      naoComparaveis: avaliacao.market.naoComparaveis,
      rankingPor: avaliacao.market.ranking,
      // Como o mercado se distribui em logistica - responde "meus concorrentes
      // estao no Full?" sem abrir anuncio por anuncio.
      logisticaDoMercado: contarLogistica(
        avaliacao.market.listings.filter((l) => l.usedInBand).map((l) => l.logisticType)
      ),
      // Retrato do mercado, sobre os anuncios COMPARAVEIS. Nao inclui
      // Classico/Premium: `listing_type_id` nao existe na pagina de busca (zero
      // ocorrencias, verificado em 2026-08-21) - so na API, que nos da 403.
      perfilDoMercado: perfilDoMercado(avaliacao.market.listings)
  };
}

function perfilDoMercado(listings: CompetitivenessResult["market"]["listings"]) {
  const comparaveis = listings.filter((l) => l.naoComparavel === null);
  const total = comparaveis.length;
  const conta = (fn: (l: (typeof comparaveis)[number]) => boolean) => comparaveis.filter(fn).length;
  const vendas = comparaveis.map((l) => l.sold?.floor ?? 0);
  const precos = comparaveis.map((l) => l.price).filter((p) => p > 0).sort((a, b) => a - b);
  return {
    total,
    logistica: contarLogistica(comparaveis.map((l) => l.logisticType)),
    freteGratis: conta((l) => l.freeShipping === true),
    lojaOficial: conta((l) => l.officialStore === true),
    internacional: conta((l) => l.international === true),
    // ESTIMATIVA, nao o campo: o ML nao publica listing_type_id na busca. Premium
    // e o tipo que paga parcelamento sem juros, entao o sinal correlaciona - mas
    // escorrega em promocao do ML ou loja oficial com condicao especial.
    provavelPremium: conta((l) => l.provavelPremium === true),
    provavelClassico: conta((l) => l.provavelPremium !== true),
    comVendaConhecida: conta((l) => l.sold !== null),
    // Soma de PISOS de faixa ("+500" conta 500), entao e um minimo, nunca o total.
    vendasSomadas: vendas.reduce((a, b) => a + b, 0),
    menorPreco: precos[0] ?? null,
    maiorPreco: precos[precos.length - 1] ?? null,
    // Apelido do vendedor so vem em parte dos cards; contamos os distintos entre
    // os que trouxeram, e a tela diz sobre quantos anuncios a conta e feita.
    vendedores: new Set(comparaveis.map((l) => l.sellerId).filter(Boolean)).size,
    comVendedorConhecido: conta((l) => Boolean(l.sellerId))
  };
}

function contarPorVeredito(avaliacoes: readonly CompetitivenessResult[]) {
  const contagem: Record<string, number> = {
    muito_competitivo: 0, competitivo: 0, nao_competitivo: 0, sem_dados: 0, bloqueado: 0
  };
  const bloqueios: Record<string, number> = {};
  for (const a of avaliacoes) {
    if (a.blockedBy) {
      contagem.bloqueado += 1;
      bloqueios[a.blockedBy] = (bloqueios[a.blockedBy] ?? 0) + 1;
      continue;
    }
    const tier = a.verdict?.tier ?? "sem_dados";
    contagem[tier] = (contagem[tier] ?? 0) + 1;
  }
  return { contagem, bloqueios: bloqueios as Record<BlockedReason, number> };
}

// Pool simples: mantem no maximo `limite` promessas vivas, preservando a ordem
// de entrada no resultado.
async function mapWithConcurrency<T, R>(
  itens: readonly T[],
  limite: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let proximo = 0;
  const trabalhadores = Array.from({ length: Math.min(limite, itens.length) }, async () => {
    while (proximo < itens.length) {
      const indice = proximo++;
      saida[indice] = await fn(itens[indice]);
    }
  });
  await Promise.all(trabalhadores);
  return saida;
}
