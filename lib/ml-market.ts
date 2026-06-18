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
  const items: CompetitorListing[] = results
    .map((item: any) => {
      const itemId = item?.item_id ? String(item.item_id) : item?.id ? String(item.id) : null;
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

  if (!items.length) return { count: 0, min: null, max: null, median: null, freeShippingCount: 0, samples: [] };
  const prices = items.map((item: any) => item.price);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  return {
    count: items.length,
    min: prices[0],
    max: prices[prices.length - 1],
    median,
    freeShippingCount: items.filter((item: any) => item.freeShipping).length,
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
