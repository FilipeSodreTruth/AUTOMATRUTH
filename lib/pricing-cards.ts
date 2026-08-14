export type AguardandoCardProduct = {
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
  thumbnail: string | null;
};

export type PricingCardItem<TDecided> =
  | { kind: "aguardando"; product: AguardandoCardProduct }
  | { kind: "decidido"; result: TDecided };

// Merge puro: pra cada produto elegivel do projeto, decide se ja tem uma
// decisao de preco (decidido) ou nao (aguardando). Quem resolve "qual e o
// resultado mais recente" e a query que monta decidedResults (distinct +
// orderBy desc) - aqui so faz o casamento 1:1 por productReviewId.
export function buildPricingCardItems<TDecided extends { productReviewId: string | null | undefined }>(
  products: AguardandoCardProduct[],
  decidedResults: TDecided[]
): PricingCardItem<TDecided>[] {
  const decidedByProductId = new Map(
    decidedResults
      .filter((result) => result.productReviewId)
      .map((result) => [result.productReviewId as string, result])
  );
  return products.map((product) => {
    const decided = decidedByProductId.get(product.id);
    return decided
      ? { kind: "decidido" as const, result: decided }
      : { kind: "aguardando" as const, product };
  });
}

export function parseBrazilianCost(value: string): number | null {
  const compact = value.trim().replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
