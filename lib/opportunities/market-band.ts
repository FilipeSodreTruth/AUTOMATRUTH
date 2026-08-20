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

export type ComparableRow = {
  id: string;
  title: string;
  price: number | null;
  permalink: string;
  position: number | null;
  included: boolean | null;
  fullShipping: boolean | null;
  sellerId: string | null;
  rawData: string | null;
};

export type MarketListing = {
  id: string;
  title: string;
  price: number;
  permalink: string;
  sellerId: string | null;
  fullShipping: boolean | null;
  sold: SoldBand | null;
  /** true quando este anuncio entrou na faixa (top N por vendas). */
  usedInBand: boolean;
};

export type MarketBand = {
  summary: PriceSummary | null;
  /** Todos os anuncios validos, com quem entrou na faixa marcado. */
  listings: MarketListing[];
  /** Quantos entraram na conta da faixa. */
  bandSize: number;
  /** Anuncios validos que nao tinham faixa de vendas legivel. */
  withoutSold: number;
};

/** Quantos "mais vendidos" formam a faixa. 10 e o padrao combinado. */
export const TAMANHO_DA_FAIXA = 10;

export function marketBand(
  comparables: readonly ComparableRow[],
  limite = TAMANHO_DA_FAIXA
): MarketBand {
  // Comparavel EXCLUIDO na revisao humana nao entra: o operador ja disse que
  // aquele anuncio nao e o mesmo produto. Pendente (null) entra - a revisao e
  // opcional, e esperar por ela travaria a analise em massa.
  const validos = comparables.filter(
    (row) => row.included !== false && typeof row.price === "number" && row.price > 0
  );

  const enriquecidos = validos.map((row) => ({
    row,
    sold: parseSoldBand(readRawText(row.rawData)),
    position: row.position ?? Number.MAX_SAFE_INTEGER
  }));

  const naFaixa = new Set(
    topBySold(enriquecidos, (e) => ({ sold: e.sold, position: e.position }), limite)
      .map((e) => e.row.id)
  );

  const listings: MarketListing[] = enriquecidos.map((e) => ({
    id: e.row.id,
    title: e.row.title,
    price: e.row.price as number,
    permalink: e.row.permalink,
    sellerId: e.row.sellerId,
    fullShipping: e.row.fullShipping,
    sold: e.sold,
    usedInBand: naFaixa.has(e.row.id)
  }));

  const precosDaFaixa = listings.filter((l) => l.usedInBand).map((l) => l.price);

  return {
    // priceSummary lanca em preco invalido; ja filtramos acima, mas so calcula
    // quando ha o que calcular.
    summary: precosDaFaixa.length ? priceSummary(precosDaFaixa) : null,
    listings,
    bandSize: precosDaFaixa.length,
    withoutSold: enriquecidos.filter((e) => e.sold === null).length
  };
}

function readRawText(rawData: string | null): string {
  const card = fromJsonString<{ rawText?: unknown; title?: unknown }>(rawData, {});
  // O rawText e o texto completo do card; o titulo e fallback pro caso de captura
  // antiga que nao trazia rawText.
  return String(card?.rawText ?? card?.title ?? "");
}
