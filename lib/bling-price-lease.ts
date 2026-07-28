export const BLING_PRICE_PUSH_LEASE_MS = 5 * 60 * 1000;

export function blingPricePushLeaseCutoff(now: Date): Date {
  return new Date(now.getTime() - BLING_PRICE_PUSH_LEASE_MS);
}

export function isBlingPricePushLeaseActive(
  updatedAt: Date,
  now: Date
): boolean {
  return updatedAt.getTime() > blingPricePushLeaseCutoff(now).getTime();
}
