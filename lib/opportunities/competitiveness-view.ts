import { contarLogistica, logisticaLabel } from "./logistic-labels";
import type { CompetitivenessResult } from "./competitiveness";

export type ItemDoEstudo = {
  id: string; inputName: string; sourceCode: string | null; cost: number | null;
  categoryId: string | null; categoryStatus: string | null;
};

export function paraTela(item: ItemDoEstudo, avaliacao: CompetitivenessResult) {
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
      selecaoManual: avaliacao.market.manualSelection,
      comparacaoAtualizadaEm: null as string | null,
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
        excluidoManualmente: l.included === false,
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
      perfilDoMercado: perfilDoMercado(avaliacao.market.listings, avaliacao.market.manualSelection)
  };
}

function perfilDoMercado(listings: CompetitivenessResult["market"]["listings"], manualSelection: boolean) {
  const comparaveis = listings.filter((l) => manualSelection ? l.usedInBand : l.naoComparavel === null);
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


export type ProdutoCompetitividade = ReturnType<typeof paraTela>;

export function resumirProdutos(produtos: readonly { bloqueio: string | null; veredito: string | null }[]) {
  const contagem: Record<string, number> = { muito_competitivo: 0, competitivo: 0, nao_competitivo: 0, sem_dados: 0, bloqueado: 0 };
  const bloqueios: Record<string, number> = {};
  for (const produto of produtos) {
    if (produto.bloqueio) {
      contagem.bloqueado += 1;
      bloqueios[produto.bloqueio] = (bloqueios[produto.bloqueio] ?? 0) + 1;
    } else {
      const tier = produto.veredito ?? "sem_dados";
      contagem[tier] = (contagem[tier] ?? 0) + 1;
    }
  }
  return { contagem, bloqueios };
}
