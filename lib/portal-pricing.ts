export const markets: Record<string, string> = {
  mercado_livre: "Mercado Livre", shopee: "Shopee", tiktok: "TikTok Shop"
};
export const labels = {
  margin: "Margem líquida", profit: "Lucro por unidade", target: "Margem desejada",
  receivable: "Valor a receber", cost: "Custo do produto", fees: "Comissão",
  fixed: "Tarifas fixas", shipping: "Frete do vendedor", tax: "Impostos", extra: "Outras despesas"
};
export const metrics = Object.keys(labels) as (keyof typeof labels)[];
export const pricingFields = ["price", ...metrics, "simulations", "price_review"];
export type Price = { market: string; type: string; price: number; approved: boolean; review?: PriceReview; variantCount?: number } &
  Partial<Record<keyof typeof labels, number>>;

export function visiblePrice(row: Price, fields: string[]): Price | null {
  if (!fields.includes("price") || (!row.approved && !fields.includes("simulations"))) return null;
  const { market, type, price, approved } = row;
  const result: Price = { market, type, price, approved };
  for (const key of metrics) {
    if (fields.includes(key) && Number.isFinite(row[key])) result[key] = row[key];
  }
  return result;
}

export type PriceReview = { version: string; decision?: "approved" | "changes"; comment?: string | null };

export function expenseTotal(row: Price) {
  // A tarifa de venda do Mercado Livre já inclui a parcela fixa.
  const fixed = row.market === "mercado_livre" ? 0 : row.fixed;
  if (fixed === undefined || row.fees === undefined || row.shipping === undefined ||
      row.tax === undefined || row.extra === undefined) return undefined;
  return fixed + row.fees + row.shipping + row.tax + row.extra;
}
