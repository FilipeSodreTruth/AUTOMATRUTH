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
import { getSessionUser, isAdmin } from "@/lib/session";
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

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem ver a competitividade.", 403);

  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  const params = request.nextUrl.searchParams;
  const desiredMarginPercent = numeroDaQuery(params.get("margem"), 20, 0, 95);
  const taxPercent = numeroDaQuery(params.get("imposto"), 6, 0, 50);
  const extraFixedFee = numeroDaQuery(params.get("encargo"), 0, 0, 100_000);
  const sellerReputation = (params.get("reputacao") || "green") as UiSellerReputation;
  const listingTypeId = params.get("tipo") === "premium" ? "gold_pro" as const : "gold_special" as const;
  // "gratis" = o vendedor paga o frete. Acima do piso do ML isso e obrigatorio, e
  // e a unica forma de o produto caro receber cotacao.
  const buyerFreeShipping = params.get("frete") === "gratis";


  const study = await prisma.sourcingBatch.findFirst({
    // Serve os dois fluxos: o estudo de catalogo (amostra de 30, com cadeia de
    // evidencia) e a varredura de mercado (planilha nome+custo, em massa).
    where: { id, projectId: project.id, userId: user.id, studyType: { in: ["catalog_opportunity", "market_scan"] } },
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

  const resultados = await mapWithConcurrency(study.items, CONCORRENCIA, async (item) => {
    const avaliacao = await evaluateCompetitiveness({
      cost: item.cost,
      categoryId: item.categoryId,
      comparables: item.comparables,
      nomeDoProduto: item.inputName,
      desiredMarginPercent,
      taxPercent,
      extraFixedFee,
      sellerReputation,
      listingTypeId,
      buyerFreeShipping
    });
    return { item, avaliacao };
  });

  return NextResponse.json({
    ok: true,
    studyId: study.id,
    parametros: { desiredMarginPercent, taxPercent, extraFixedFee, sellerReputation, listingTypeId, buyerFreeShipping },
    // Categorias que travaram produtos por falta de cadastro de peso/dimensao -
    // a tela usa pra pedir o cadastro de uma vez em vez de produto a produto.
    categoriasSemDimensao: await missingDimensionCategories(
      resultados
        .filter((r) => r.avaliacao.blockedBy === "dimensao_nao_cadastrada")
        .map((r) => r.item.categoryId)
    ),
    resumo: contarPorVeredito(resultados.map((r) => r.avaliacao)),
    produtos: resultados.map(({ item, avaliacao }) => ({
      id: item.id,
      nome: item.inputName,
      codigo: item.sourceCode,
      custo: item.cost,
      categoryId: item.categoryId,
      categoryStatus: item.categoryStatus,
      veredito: avaliacao.verdict?.tier ?? null,
      bloqueio: avaliacao.blockedBy,
      precoAlvo: avaliacao.verdict?.targetPrice ?? null,
      mercado: avaliacao.verdict?.market
        ? {
            min: avaliacao.verdict.market.min,
            mediana: avaliacao.verdict.market.median,
            max: avaliacao.verdict.market.max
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
    }))
  });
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
