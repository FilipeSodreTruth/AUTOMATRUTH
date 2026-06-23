import { meliFetchCached } from "@/lib/meli-client";
import { fetchCategoryTrends, fetchCompetitorPricing, fetchListingFee } from "@/lib/ml-market";

// Analise de UM produto para sourcing: dado o nome (e opcionalmente o custo),
// casa com o catalogo do ML e devolve sinais de mercado + um SCORE de atratividade
// (0-100). So Mercado Livre por enquanto. Heuristica - nao e numero exato de vendas.
export type SourcingAnalysis = {
  inputName: string;
  cost: number | null;
  matched: boolean;
  catalogProductId: string | null;
  productName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  permalink: string | null;
  competitors: number;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  freeShippingCount: number;
  feeClassic: number | null; // comissao (gold_special) no preco mediano
  feePremium: number | null; // comissao (gold_pro)
  netClassic: number | null; // mediana - comissao = quanto sobra (antes do custo do produto e envio)
  marginPct: number | null; // se ha custo: (netClassic - custo)/mediana
  trendsMatch: boolean;
  trends: string[];
  demandScore: number; // 0-100
  competitionScore: number; // 0-100 (maior = menos saturado)
  marginScore: number; // 0-100
  score: number; // 0-100 ponderado
  reasons: string[];
};

function norm(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function tokens(value: string) {
  return new Set(norm(value).split(/\s+/).filter((w) => w.length >= 3));
}
function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}
function round2(n: number) {
  return Number(n.toFixed(2));
}

// Melhor produto de catalogo para o nome: maior sobreposicao de tokens; empate
// fica com a ordem de relevancia do ML (results[0]).
function pickBest(results: any[], name: string) {
  const wanted = tokens(name);
  let best: any = null;
  let bestScore = -1;
  results.forEach((r, index) => {
    const cand = tokens(String(r?.name ?? ""));
    let overlap = 0;
    for (const t of wanted) if (cand.has(t)) overlap++;
    const score = overlap * 100 - index; // desempata pela relevancia
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  });
  return best;
}

export async function analyzeSourcingProduct(inputName: string, cost?: number | null): Promise<SourcingAnalysis> {
  const name = String(inputName || "").trim();
  const base: SourcingAnalysis = {
    inputName: name,
    cost: cost != null && Number.isFinite(cost) && cost > 0 ? cost : null,
    matched: false,
    catalogProductId: null,
    productName: null,
    categoryId: null,
    categoryName: null,
    permalink: null,
    competitors: 0,
    priceMin: null,
    priceMedian: null,
    priceMax: null,
    freeShippingCount: 0,
    feeClassic: null,
    feePremium: null,
    netClassic: null,
    marginPct: null,
    trendsMatch: false,
    trends: [],
    demandScore: 0,
    competitionScore: 0,
    marginScore: 0,
    score: 0,
    reasons: []
  };
  if (!name) return { ...base, reasons: ["Informe o nome do produto."] };

  // 1) Categoria (domain_discovery) + 2) produto de catalogo por nome (products/search).
  const [discovery, search] = await Promise.all([
    meliFetchCached("https://api.mercadolibre.com/sites/MLB/domain_discovery/search", { query: { q: name, limit: 1 } }),
    meliFetchCached("https://api.mercadolibre.com/products/search", { query: { status: "active", site_id: "MLB", q: name } })
  ]);
  const discTop = Array.isArray(discovery.body) ? (discovery.body as any[])[0] : null;
  let categoryId: string | null = discTop?.category_id ?? null;
  const categoryName: string | null = discTop?.category_name ?? null;

  const results = Array.isArray((search.body as any)?.results) ? (search.body as any).results : [];
  const best = pickBest(results, name);
  const catalogProductId = best?.id ? String(best.id) : null;
  if (best?.category_id) categoryId = String(best.category_id);

  base.categoryId = categoryId;
  base.categoryName = categoryName;
  base.productName = best?.name ?? null;

  if (!catalogProductId) {
    return { ...base, reasons: ["Nao encontrei esse produto no catalogo do Mercado Livre (sem concorrentes/preco para analisar)."] };
  }
  base.matched = true;
  base.catalogProductId = catalogProductId;
  base.permalink = `https://www.mercadolivre.com.br/p/${catalogProductId}`;

  // 3) Concorrencia + faixa de preco.
  const pricing = await fetchCompetitorPricing(catalogProductId);
  const competitors = pricing?.count ?? 0;
  base.competitors = competitors;
  base.priceMin = pricing?.min ?? null;
  base.priceMedian = pricing?.median ?? null;
  base.priceMax = pricing?.max ?? null;
  base.freeShippingCount = pricing?.freeShippingCount ?? 0;
  const median = pricing?.median ?? null;

  // 4) Comissao no preco mediano (Classico e Premium) -> quanto sobra.
  if (median && categoryId) {
    const [c, p] = await Promise.all([
      fetchListingFee(categoryId, median, "gold_special"),
      fetchListingFee(categoryId, median, "gold_pro")
    ]);
    base.feeClassic = c?.saleFeeAmount ?? null;
    base.feePremium = p?.saleFeeAmount ?? null;
    if (base.feeClassic != null) base.netClassic = round2(median - base.feeClassic);
    if (base.netClassic != null && base.cost) base.marginPct = round2(((base.netClassic - base.cost) / median) * 100);
  }

  // 5) Demanda: buscas em alta da categoria (trends) batem com o nome?
  const trends = categoryId ? await fetchCategoryTrends(categoryId) : [];
  base.trends = trends.slice(0, 8);
  const nameTokens = tokens(name);
  base.trendsMatch = trends.some((t) => {
    for (const w of tokens(t)) if (nameTokens.has(w)) return true;
    return false;
  });

  // --- SCORE (heuristica, pesos ajustaveis) ---
  // Demanda: mais concorrentes = produto mais procurado (proxy) + bonus se em trends.
  base.demandScore = Math.round(clamp((Math.min(competitors, 20) / 20) * 70, 0, 70) + (base.trendsMatch ? 30 : 0));
  // Concorrencia: poucos anuncios = mais facil ganhar; satura acima de ~15.
  base.competitionScore = competitors === 0 ? 0 : competitors <= 15 ? 100 : Math.max(0, Math.round(100 - (competitors - 15) * 3));
  // Margem: quanto sobra (com custo, margem real; sem custo, % que sobra apos a comissao).
  const marginBase = base.cost && median ? ((base.netClassic ?? 0) - base.cost) / median : median && base.netClassic != null ? base.netClassic / median : 0;
  base.marginScore = Math.round(clamp(marginBase * 100 * (base.cost ? 2 : 1), 0, 100));
  base.score = Math.round(0.4 * base.demandScore + 0.25 * base.competitionScore + 0.35 * base.marginScore);

  const reasons: string[] = [];
  reasons.push(`${competitors} concorrente(s) no catalogo` + (median ? ` · mediana R$ ${median.toFixed(2)}` : ""));
  if (base.netClassic != null) reasons.push(`Sobra R$ ${base.netClassic.toFixed(2)} apos a comissao (Classico)` + (base.marginPct != null ? ` · margem ${base.marginPct.toFixed(0)}% sobre o custo` : ""));
  if (base.trendsMatch) reasons.push("Aparece nas buscas em alta da categoria");
  if (competitors === 0) reasons.push("Sem concorrentes no catalogo (pode ser nicho novo OU sem demanda)");
  if (competitors > 30) reasons.push("Mercado saturado (muitos vendedores)");
  base.reasons = reasons;

  return base;
}
