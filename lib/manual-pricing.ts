export function parseManualPrices(value: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!value || typeof value !== "object") return map;
  for (const [productId, price] of Object.entries(value as Record<string, unknown>)) {
    const parsed = Number(price);
    if (Number.isFinite(parsed) && parsed > 0) map.set(productId, parsed);
  }
  return map;
}

// Geracao de preco sempre exige selecao manual do operador - sem isso a
// rota processava implicitamente TODOS os produtos elegiveis do projeto.
export function readProductReviewIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = value.filter((item): item is string => typeof item === "string" && item.length > 0);
  return ids.length > 0 ? ids : null;
}
