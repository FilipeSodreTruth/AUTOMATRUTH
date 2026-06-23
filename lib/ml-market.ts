import { meliFetch } from "@/lib/meli-client";

// --- Preco de concorrentes (anuncios do mesmo produto de catalogo) ---
export type CompetitorListing = {
  itemId: string | null;
  price: number;
  sellerId: number | null;
  freeShipping: boolean;
  listingType: string | null;
  permalink: string | null;
};

export type CompetitorPricing = {
  count: number;
  min: number | null;
  max: number | null;
  median: number | null;
  freeShippingCount: number;
  // Vendas (estimativa): soma e maior `sold_quantity` dos anuncios desse produto
  // de catalogo (o "+X vendidos" que o ML mostra). 0 quando a API nao expoe.
  soldTotal: number;
  soldMax: number;
  samples: CompetitorListing[];
};

// O /items/{id} de anuncio de outro vendedor da 403, entao montamos o link do
// anuncio pelo item_id (formato produto.mercadolivre.com.br/MLB-XXXX, que o site
// resolve no navegador).
function listingPermalink(itemId: string | null) {
  if (!itemId) return null;
  return `https://produto.mercadolivre.com.br/${itemId.replace(/^MLB/, "MLB-")}`;
}

export async function fetchCompetitorPricing(mlProductId: string): Promise<CompetitorPricing | null> {
  const response = await meliFetch(`https://api.mercadolibre.com/products/${mlProductId}/items`, { query: { limit: 20 } });
  if (!response.ok) return null;
  const results = Array.isArray((response.body as any)?.results) ? (response.body as any).results : [];
  // Vendas por anuncio (sold_quantity) - varios nomes possiveis na resposta.
  const soldOf = (item: any) =>
    Number(item?.sold_quantity ?? item?.soldQuantity ?? item?.metrics?.sold_quantity ?? 0) || 0;
  let soldTotal = 0;
  let soldMax = 0;
  const items: CompetitorListing[] = results
    .map((item: any) => {
      const itemId = item?.item_id ? String(item.item_id) : item?.id ? String(item.id) : null;
      const sold = soldOf(item);
      soldTotal += sold;
      if (sold > soldMax) soldMax = sold;
      return {
        itemId,
        price: Number(item?.price),
        sellerId: item?.seller_id ?? null,
        freeShipping: Boolean(item?.shipping?.free_shipping),
        listingType: item?.listing_type_id ?? null,
        permalink: listingPermalink(itemId)
      };
    })
    .filter((item: CompetitorListing) => Number.isFinite(item.price) && item.price > 0)
    .sort((a: CompetitorListing, b: CompetitorListing) => a.price - b.price);

  if (!items.length) return { count: 0, min: null, max: null, median: null, freeShippingCount: 0, soldTotal: 0, soldMax: 0, samples: [] };
  const prices = items.map((item: any) => item.price);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  return {
    count: items.length,
    min: prices[0],
    max: prices[prices.length - 1],
    median,
    freeShippingCount: items.filter((item: any) => item.freeShipping).length,
    soldTotal,
    soldMax,
    samples: items.slice(0, 8)
  };
}

// --- Comissao / tarifa do ML (sale_fee) ---
export type ListingFee = {
  listingType: string;
  saleFeeAmount: number;
  percentage: number | null;
  fixedFee: number | null;
};

// Limite do frete gratis obrigatorio no ML Brasil (produto novo).
export const FREE_SHIPPING_THRESHOLD = 79;

// "1,690KG" / "1.69 kg" / "500 g" -> kg. null se nao der pra ler.
export function parseWeightKg(value: unknown): number | null {
  if (value == null) return null;
  const text = String(value).trim().toLowerCase().replace(",", ".");
  const match = text.match(/([\d.]+)\s*(kg|g)?/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  return match[2] === "g" ? num / 1000 : num; // sem unidade assume kg
}

// "22CM" / "22 cm" / "22" -> cm.
export function parseDimCm(value: unknown): number | null {
  if (value == null) return null;
  const num = Number(String(value).trim().toLowerCase().replace(",", ".").replace(/cm/g, "").trim());
  return Number.isFinite(num) && num > 0 ? num : null;
}

// Peso considerado pelo ML = maior entre peso real e peso cubado (AxLxC / 6000).
export function chargeableWeightKg(realKg: number | null, h: number | null, w: number | null, l: number | null): number | null {
  const cubed = h && w && l ? (h * w * l) / 6000 : null;
  const candidates = [realKg, cubed].filter((value): value is number => value != null && value > 0);
  return candidates.length ? Math.max(...candidates) : null;
}

// Termos de busca em alta na categoria (trends) - o que os compradores procuram.
// Base para otimizar o titulo (o ML rankeia muito por relevancia do titulo).
export async function fetchCategoryTrends(categoryId: string, limit = 15): Promise<string[]> {
  const response = await meliFetch(`https://api.mercadolibre.com/trends/MLB/${categoryId}`);
  if (!response.ok || !Array.isArray(response.body)) return [];
  return (response.body as any[])
    .map((trend) => String(trend?.keyword ?? "").trim())
    .filter(Boolean)
    .slice(0, limit);
}

// gold_special = Classico; gold_pro = Premium (comissao maior, parcelamento sem juros).
export async function fetchListingFee(categoryId: string, price: number, listingType = "gold_special"): Promise<ListingFee | null> {
  const response = await meliFetch("https://api.mercadolibre.com/sites/MLB/listing_prices", {
    query: { price, category_id: categoryId, listing_type_id: listingType }
  });
  if (!response.ok) return null;
  const body = response.body as any;
  const saleFeeAmount = Number(body?.sale_fee_amount);
  if (!Number.isFinite(saleFeeAmount)) return null;
  return {
    listingType,
    saleFeeAmount,
    percentage: Number.isFinite(Number(body?.sale_fee_details?.percentage_fee)) ? Number(body.sale_fee_details.percentage_fee) : null,
    fixedFee: Number.isFinite(Number(body?.sale_fee_details?.fixed_fee)) ? Number(body.sale_fee_details.fixed_fee) : null
  };
}
