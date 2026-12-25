import { newProduct, confirmedPrice, type Analysis, type Product } from "./meeting-project";
import { compareAt, priceInReais, type MeetingQuote } from "./sales-meeting";
import type { MlPackageDimensions } from "./ml-package-dimensions";

export type CatalogRow = {
  sku: string;
  name: string;
  cost: string;
  price: string;
  source: string;
  dimensions?: MlPackageDimensions;
};
export function catalogProduct(
  row: CatalogRow,
  id: number,
  listingTypeId: string,
  free: boolean,
  goal: string,
  ads?: string
): Product {
  const product = newProduct(id, ads);
  const d = row.dimensions;
  return {
    ...product,
    catalog: { sku: row.sku, simulated: false },
    scenario: { ...product.scenario, name: row.name.trim(), cost: row.cost, price: row.price, goal },
    listing: {
      ...product.listing,
      listingTypeId,
      free,
      ...(d
        ? {
            packageMode: "manual" as const,
            weightG: String(d.weightG),
            heightCm: String(d.heightCm),
            widthCm: String(d.widthCm),
            lengthCm: String(d.lengthCm)
          }
        : {})
    }
  };
}

// O primeiro preço serve apenas para descobrir a faixa de tarifas. O valor
// exibido precisa passar pela cotação do próprio preço, inclusive após mudança de faixa.
export async function catalogTarget(a: Analysis, get: (price: number) => Promise<MeetingQuote | null>) {
  const cost = priceInReais(a.scenario.cost);
  if (!cost || !a.scenario.tax || a.listing.manual) return null;
  if (a.scenario.price.trim() && !a.result) return null;
  let initial = a.result?.target;
  if (!a.result) {
    const seed = Math.min(999999999, Math.max(10, Math.round(cost * 200) / 100));
    const row = await get(seed);
    if (!row) return null;
    initial = compareAt(a.scenario, seed.toFixed(2), { ...a.pricing, quotes: { [seed]: row } })?.target;
  }
  return confirmedPrice(a.scenario, a.pricing, initial ?? null, "target", get);
}
