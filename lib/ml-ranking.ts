import { meliFetch } from "@/lib/meli-client";
import { fetchCompetitorPricing } from "@/lib/ml-market";

export type RankingListing = {
  itemId: string | null;
  price: number;
  freeShipping: boolean;
  listingType: string | null;
  permalink: string | null;
};

export type RankingItem = {
  position: number;
  kind: "catalog" | "seller"; // catalog = produto de catalogo (tem concorrentes/preco); seller = produto de vendedor (so nome/foto)
  catalogProductId: string | null;
  categoryId: string | null;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  permalink: string | null;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  sellers: number;
  listings: RankingListing[];
};

export type RankingResultData = {
  niche: string;
  categoryId: string | null;
  categoryName: string | null;
  items: RankingItem[];
};

// Mais vendidos de um nicho, DIRETO na API do ML (sem n8n):
// nicho -> domain_discovery (categoria) -> highlights (top por categoria) ->
// resolve nome/marca/foto (/products/{id}) e faixa de preco real (/products/{id}/items).
export async function searchBestsellers(niche: string, limit = 12): Promise<RankingResultData> {
  const discovery = await meliFetch("https://api.mercadolibre.com/sites/MLB/domain_discovery/search", { query: { q: niche, limit: 1 } });
  const top = Array.isArray(discovery.body) ? (discovery.body as any[])[0] : null;
  const categoryId = top?.category_id ?? null;
  const categoryName = top?.category_name ?? null;
  if (!categoryId) return { niche, categoryId: null, categoryName: null, items: [] };

  const highlights = await meliFetch(`https://api.mercadolibre.com/highlights/MLB/category/${categoryId}`);
  const content = Array.isArray((highlights.body as any)?.content) ? (highlights.body as any).content : [];
  // PRODUCT = produto de catalogo (resolve em /products/{id}); USER_PRODUCT =
  // produto do vendedor (resolve em /user-products/{id}). ITEM da 403, ignoramos.
  const entries = content
    .filter((entry: any) => (entry?.type === "PRODUCT" || entry?.type === "USER_PRODUCT") && entry?.id)
    .slice(0, limit)
    .map((entry: any) => ({ id: String(entry.id), type: String(entry.type), position: Number(entry.position) || 0 }));

  const resolved = await Promise.all(entries.map((entry: { id: string; type: string; position: number }) => resolveHighlight(entry, categoryId)));
  const items = resolved.filter((item): item is RankingItem => item !== null);
  items.sort((a, b) => a.position - b.position);
  return { niche, categoryId, categoryName, items };
}

function attrBrand(attributes: any): string | null {
  const arr = Array.isArray(attributes) ? attributes : [];
  return arr.find((attr: any) => attr?.id === "BRAND")?.value_name ?? null;
}

function listingsFromPricing(pricing: Awaited<ReturnType<typeof fetchCompetitorPricing>>): RankingListing[] {
  return (pricing?.samples ?? []).map((listing) => ({
    itemId: listing.itemId,
    price: listing.price,
    freeShipping: listing.freeShipping,
    listingType: listing.listingType,
    permalink: listing.permalink
  }));
}

async function resolveHighlight(entry: { id: string; type: string; position: number }, categoryId: string): Promise<RankingItem | null> {
  if (entry.type === "PRODUCT") {
    const [detail, pricing] = await Promise.all([
      meliFetch(`https://api.mercadolibre.com/products/${entry.id}`),
      fetchCompetitorPricing(entry.id)
    ]);
    if (!detail.ok) return null;
    const body = detail.body as any;
    return {
      position: entry.position,
      kind: "catalog",
      catalogProductId: entry.id,
      categoryId,
      name: body?.name ?? "Produto sem titulo",
      brand: attrBrand(body?.attributes),
      imageUrl: body?.pictures?.[0]?.url ?? body?.pictures?.[0]?.secure_url ?? null,
      permalink: body?.permalink ?? null,
      priceMin: pricing?.min ?? null,
      priceMedian: pricing?.median ?? null,
      priceMax: pricing?.max ?? null,
      sellers: pricing?.count ?? 0,
      listings: listingsFromPricing(pricing)
    };
  }

  // USER_PRODUCT: produto do vendedor. So tem preco/anuncios se estiver casado
  // com um produto de catalogo (catalog_product_id).
  const detail = await meliFetch(`https://api.mercadolibre.com/user-products/${entry.id}`);
  if (!detail.ok) return null;
  const body = detail.body as any;
  const catalogId = body?.catalog_product_id ?? null;
  const pricing = catalogId ? await fetchCompetitorPricing(catalogId) : null;
  return {
    position: entry.position,
    kind: catalogId ? "catalog" : "seller",
    catalogProductId: catalogId,
    categoryId,
    name: body?.name ?? "Produto sem titulo",
    brand: attrBrand(body?.attributes),
    imageUrl: body?.pictures?.[0]?.secure_url ?? body?.pictures?.[0]?.url ?? null,
    permalink: null,
    priceMin: pricing?.min ?? null,
    priceMedian: pricing?.median ?? null,
    priceMax: pricing?.max ?? null,
    sellers: pricing?.count ?? 0,
    listings: listingsFromPricing(pricing)
  };
}
