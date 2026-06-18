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

// ESTIMATIVA grosseira do custo de frete gratis que o vendedor paga (Mercado
// Envios, reputacao verde, 2026), por peso considerado. NAO e a tabela oficial
// (que e logada e varia por preco/regiao/reputacao) - serve so de chute inicial
// editavel na tela. Ordem de grandeza calibrada com o relatorio de pesquisa.
export function estimateShippingCost(chargeableKg: number | null): number | null {
  if (chargeableKg == null) return null;
  const tiers: Array<[number, number]> = [
    [0.3, 17], [0.5, 18], [1, 19], [2, 21], [3, 23], [4, 25], [5, 28], [9, 34], [13, 40], [17, 47], [23, 55], [30, 64]
  ];
  for (const [maxKg, cost] of tiers) if (chargeableKg <= maxKg) return cost;
  return 75;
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

// CEP de referencia (centro de SP) para estimar o frete. O custo real varia com a
// origem/destino, mas serve de referencia bem mais precisa que a tabela por peso.
export const SHIPPING_REF_ZIP = "01310100";

// Frete REAL do ML para um produto, lido dos anuncios concorrentes (mesmo produto
// de catalogo = mesmo peso/dimensao). Em /items/{id}/shipping_options, a opcao de
// frete gratis traz `list_cost` = o que o VENDEDOR paga (desconto de reputacao ja
// embutido). Pega a mediana de ate 3 concorrentes. null se nenhum responder.
export async function fetchRealShippingCost(itemIds: Array<string | null>, zip = SHIPPING_REF_ZIP): Promise<number | null> {
  const ids = itemIds.filter((id): id is string => Boolean(id)).slice(0, 3);
  if (!ids.length) return null;
  const costs = (
    await Promise.all(
      ids.map(async (id) => {
        const response = await meliFetch(`https://api.mercadolibre.com/items/${id}/shipping_options`, { query: { zip_code: zip } });
        if (!response.ok) return null;
        const options = Array.isArray((response.body as any)?.options) ? (response.body as any).options : [];
        // Opcao de frete gratis (comprador paga 0); senao a primeira com list_cost.
        const free = options.find((o: any) => Number(o?.cost) === 0 && Number.isFinite(Number(o?.list_cost)));
        const pick = free ?? options.find((o: any) => Number.isFinite(Number(o?.list_cost)));
        const cost = pick ? Number(pick.list_cost) : NaN;
        return Number.isFinite(cost) && cost > 0 ? cost : null;
      })
    )
  ).filter((cost): cost is number => cost != null);
  if (!costs.length) return null;
  costs.sort((a, b) => a - b);
  const mid = Math.floor(costs.length / 2);
  return costs.length % 2 ? costs[mid] : Number(((costs[mid - 1] + costs[mid]) / 2).toFixed(2));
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
