export const FREE_SHIPPING_THRESHOLD = 79.9;

export type FreeShippingPreference = "automatic" | "always";

export function resolveBuyerFreeShipping(preference: FreeShippingPreference, price: number) {
  return preference === "always" || price >= FREE_SHIPPING_THRESHOLD;
}

export function normalizeFreeShippingPreference(value: unknown): FreeShippingPreference {
  return value === "always" ? "always" : "automatic";
}
