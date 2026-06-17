import { meliFetch } from "@/lib/meli-client";
import { fetchCompetitorPricing } from "@/lib/ml-market";

export type RankingItem = {
  position: number;
  catalogProductId: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  permalink: string | null;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  sellers: number;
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
  const products = content
    .filter((entry: any) => entry?.type === "PRODUCT" && entry?.id)
    .slice(0, limit)
    .map((entry: any) => ({ id: String(entry.id), position: Number(entry.position) || 0 }));

  const items = await Promise.all(
    products.map(async (entry: { id: string; position: number }) => {
      const [detail, pricing] = await Promise.all([
        meliFetch(`https://api.mercadolibre.com/products/${entry.id}`),
        fetchCompetitorPricing(entry.id)
      ]);
      const body = detail.body as any;
      const attrs = Array.isArray(body?.attributes) ? body.attributes : [];
      const brand = attrs.find((attr: any) => attr?.id === "BRAND")?.value_name ?? null;
      const picture = body?.pictures?.[0]?.url ?? body?.pictures?.[0]?.secure_url ?? null;
      return {
        position: entry.position,
        catalogProductId: entry.id,
        name: body?.name ?? "Produto sem titulo",
        brand,
        imageUrl: picture,
        permalink: body?.permalink ?? null,
        priceMin: pricing?.min ?? null,
        priceMedian: pricing?.median ?? null,
        priceMax: pricing?.max ?? null,
        sellers: pricing?.count ?? 0
      } satisfies RankingItem;
    })
  );

  items.sort((a, b) => a.position - b.position);
  return { niche, categoryId, categoryName, items };
}
