// Faixa de preco do mercado a partir dos comparaveis JA capturados pelo navegador
// (SourcingComparable). Metade "mercado" do veredito de competitividade - nao
// depende de nada do nosso lado (custo, margem, dimensao), so do que foi visto na
// busca do Mercado Livre.
//
// A faixa de vendas nao tem coluna propria: o card inteiro ja e persistido em
// SourcingComparable.rawData (browser-capture/route.ts), incluindo o `rawText` com
// o "+5mil vendidos". Lemos de la em vez de criar campo e migration - o dado ja
// esta no banco desde a captura.

import { fromJsonString } from "@/lib/json";
import { priceSummary, type PriceSummary } from "./decision";
import { parseSoldBand, topBySold, type SoldBand } from "./sold-band";
import { compararComNome, type MotivoExclusao } from "./scan-comparability";

export type ComparableRow = {
  id: string;
  title: string;
  price: number | null;
  permalink: string;
  position: number | null;
  included: boolean | null;
  fullShipping: boolean | null;
  freeShipping: boolean | null;
  sponsored: boolean | null;
  sellerId: string | null;
  rawData: string | null;
  reviewedAt?: Date | null;
};

export type MarketListing = {
  id: string;
  title: string;
  price: number;
  permalink: string;
  sellerId: string | null;
  fullShipping: boolean | null;
  sold: SoldBand | null;
  /** fulfillment | cross_docking | xd_drop_off | drop_off | self_service. */
  logisticType: string | null;
  /** Foto do anuncio, para o card na tela. */
  imageUrl: string | null;
  /** Frete gratis para o comprador. */
  freeShipping: boolean | null;
  /** Selo de loja oficial. */
  officialStore: boolean | null;
  /** Anuncio internacional (cross-border). */
  international: boolean | null;
  /**
   * PROVAVELMENTE Premium - estimado pelo parcelamento sem juros, que e o que o
   * vendedor compra ao escolher Premium. NAO e o campo `listing_type_id`, que a
   * pagina de busca nao publica.
   */
  provavelPremium: boolean | null;
  /** Por que ficou fora da faixa, quando nao e comparavel. */
  naoComparavel: MotivoExclusao | null;
  /** Selo "MAIS VENDIDO" do proprio ML. Raro, mas e o sinal de venda mais forte da busca. */
  bestSeller: boolean;
  /** true quando este anuncio entrou na faixa que gerou a mediana. */
  usedInBand: boolean;
  included: boolean | null;
};

export type MarketBand = {
  summary: PriceSummary | null;
  /** Todos os anuncios validos, com quem entrou na faixa marcado. */
  listings: MarketListing[];
  /** Quantos entraram na conta da faixa. */
  bandSize: number;
  /** Anuncios validos que nao tinham faixa de vendas legivel. */
  withoutSold: number;
  /** Anuncios patrocinados descartados (pagaram pelo topo, nao venderam pra chegar la). */
  sponsoredIgnored: number;
  /** Anuncios descartados por nao serem comparaveis (kit, outro publico, outra peca). */
  naoComparaveis: number;
  /**
   * Como os "mais vendidos" foram escolhidos. "vendas" so acontece se o layout do
   * ML publicar o numero; a busca verificada em 2026-08-20 NAO publica, entao na
   * pratica e "relevancia" - e a tela precisa dizer isso.
   */
  ranking: "vendas" | "relevancia";
  manualSelection: boolean;
};

/** Quantos "mais vendidos" formam a faixa. 10 e o padrao combinado. */
export const TAMANHO_DA_FAIXA = 10;

export function marketBand(
  comparables: readonly ComparableRow[],
  limite = TAMANHO_DA_FAIXA,
  /** Nome do produto da planilha - habilita o filtro de comparabilidade. */
  nomeDoProduto?: string | null,
  manualSelection = false
): MarketBand {
  // Comparavel EXCLUIDO na revisao humana nao entra: o operador ja disse que
  // aquele anuncio nao e o mesmo produto. Pendente (null) entra - a revisao e
  // opcional, e esperar por ela travaria a analise em massa.
  const validos = comparables.filter(
    (row) => (manualSelection || row.included !== false) && typeof row.price === "number" && Number.isFinite(row.price) && row.price > 0
  );

  const enriquecidos = validos.map((row) => {
    const raw = fromJsonString<{
      rawText?: unknown; title?: unknown; bestSeller?: unknown;
      soldQuantity?: unknown; logisticType?: unknown; imageUrl?: unknown;
      officialStore?: unknown; international?: unknown; semJuros?: unknown;
    }>(row.rawData, {});

    // Vendas: o numero do payload de telemetria do ML vence o texto do card. O ML
    // arredonda (100, 10.000, 100.000), entao continua sendo PISO - mas chega
    // como inteiro e nao depende de o layout imprimir "+10mil vendidos", que
    // varia por sessao.
    const numerico = typeof raw?.soldQuantity === "number" && raw.soldQuantity >= 0
      ? { floor: Math.trunc(raw.soldQuantity), approximate: true, source: "telemetria" }
      : null;

    // Comparabilidade: kit x unidade, outra peca, outro publico. Sem o nome do
    // produto nao da pra julgar, entao tudo passa - e o comportamento antigo.
    const veredito = nomeDoProduto
      ? compararComNome(nomeDoProduto, row.title)
      : { comparavel: true, motivo: null as MotivoExclusao | null };

    return {
      row,
      sold: numerico ?? parseSoldBand(String(raw?.rawText ?? raw?.title ?? "")),
      logisticType: typeof raw?.logisticType === "string" ? raw.logisticType : null,
      imageUrl: typeof raw?.imageUrl === "string" ? raw.imageUrl : null,
      officialStore: raw?.officialStore === true,
      international: raw?.international === true,
      provavelPremium: raw?.semJuros === true,
      naoComparavel: (manualSelection && row.included === true) || veredito.comparavel ? null : veredito.motivo,
      bestSeller: raw?.bestSeller === true,
      position: row.position ?? Number.MAX_SAFE_INTEGER
    };
  });

  // PATROCINADO FORA DA FAIXA. Ele esta no topo porque pagou, nao porque vende -
  // na verificacao de 2026-08-20, 10 dos 56 cards eram anuncio. Incluir faria a
  // "faixa dos mais vendidos" ser, em boa parte, a faixa de quem mais investe em
  // midia. Continua visivel na tela, so nao entra na mediana.
  // Fora da faixa: patrocinado (pagou pelo topo) e nao-comparavel (kit contra
  // unidade, outra peca, outro publico). Os dois continuam visiveis na tela com o
  // motivo - sumir com eles esconderia por que a faixa ficou daquele tamanho.
  const elegiveis = enriquecidos.filter((e) => manualSelection
    ? e.row.included === true
    : e.row.sponsored !== true && e.naoComparavel === null);

  // Ranking: se o layout do ML publicar a quantidade vendida, usa ela. A busca
  // verificada NAO publica (zero ocorrencias de "N vendidos" na pagina inteira),
  // entao na pratica cai no selo "MAIS VENDIDO" + posicao organica - que e a
  // ordem de relevancia do proprio ML, o melhor proxy disponivel.
  const temVendas = elegiveis.some((e) => e.sold !== null);
  const ranking: MarketBand["ranking"] = temVendas ? "vendas" : "relevancia";

  const ordenados = manualSelection
    ? elegiveis
    : temVendas
    ? topBySold(elegiveis, (e) => ({ sold: e.sold, position: e.position }), limite)
    : [...elegiveis]
        .sort((a, b) => Number(b.bestSeller) - Number(a.bestSeller) || a.position - b.position)
        .slice(0, limite);

  const naFaixa = new Set(ordenados.map((e) => e.row.id));

  const listings: MarketListing[] = enriquecidos.map((e) => ({
    id: e.row.id,
    title: e.row.title,
    price: e.row.price as number,
    permalink: e.row.permalink,
    sellerId: e.row.sellerId,
    fullShipping: e.row.fullShipping,
    sold: e.sold,
    logisticType: e.logisticType,
    imageUrl: e.imageUrl,
    freeShipping: e.row.freeShipping,
    officialStore: e.officialStore,
    international: e.international,
    provavelPremium: e.provavelPremium,
    naoComparavel: e.naoComparavel,
    bestSeller: e.bestSeller,
    usedInBand: naFaixa.has(e.row.id),
    included: e.row.included
  }));

  const precosDaFaixa = listings.filter((l) => l.usedInBand).map((l) => l.price);

  return {
    summary: precosDaFaixa.length ? priceSummary(precosDaFaixa) : null,
    listings,
    bandSize: precosDaFaixa.length,
    withoutSold: elegiveis.filter((e) => e.sold === null).length,
    sponsoredIgnored: enriquecidos.filter((e) => e.row.sponsored === true && !naFaixa.has(e.row.id)).length,
    naoComparaveis: enriquecidos.filter((e) => e.row.sponsored !== true && e.naoComparavel !== null).length,
    ranking,
    manualSelection
  };
}
