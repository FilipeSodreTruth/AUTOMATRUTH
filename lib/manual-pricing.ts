export function parseManualPrices(value: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!value || typeof value !== "object") return map;
  for (const [productId, price] of Object.entries(value as Record<string, unknown>)) {
    const parsed = Number(price);
    if (Number.isFinite(parsed) && parsed > 0) map.set(productId, parsed);
  }
  return map;
}
