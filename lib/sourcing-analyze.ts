import { meliFetchCached } from "@/lib/meli-client";
import { fetchCategoryTrends, fetchCompetitorPricing, fetchListingFee } from "@/lib/ml-market";
import { buildMlLookupRequest, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";

// Analise de produtos para sourcing: dado o nome (e opcionalmente custo/GTIN),
// casa com o catalogo do ML e devolve sinais de mercado + um veredito/score.
// So Mercado Livre. Heuristica - nao e numero exato de vendas.
//
// O MATCH confiavel vem do GTIN (codigo de barras): analyzeSourcingRow reusa a
// mesma maquina de lookup da IMPORTACAO (buildMlLookupRequest -> executeMlLookup ->
// resolveMlLookupToImportPayload), que busca por product_identifier=<gtin> e so
// cai no nome quando nao ha codigo de barras. analyzeSourcingProduct (so nome) e o
// caminho fuzzy legado, usado como fallback e pelo testador de 1 produto.
export type CandidateOption = {
  id: string;
  name: string;
  thumbnail: string | null;
  via: "gtin" | "nome";
  score: number;
  categoryId: string | null;
};

export type SourcingAnalysis = {
  inputName: string;
  cost: number | null;
  matched: boolean;
  matchVia: "gtin" | "nome" | "link" | null;
  matchConfidence: "alta" | "media" | "baixa";
  catalogProductId: string | null;
  productName: string | null;
  productImage: string | null;
  categoryName: string | null;
  permalink: string | null;
  competitors: number;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  freeShippingCount: number;
  soldTotal: number; // estimativa de vendas (soma do "+X vendidos" dos anuncios)
  soldMax: number; // o anuncio mais vendido desse produto
  highlightPosition: number | null; // posicao nos mais vendidos da categoria (null = nao esta)
  feeClassic: number | null;
  feePremium: number | null;
  netClassic: number | null;
  marginPct: number | null;
  trendsMatch: boolean;
  trends: string[];
  hasData: boolean; // tem concorrentes/preco para avaliar de verdade
  candidates: string[]; // DEBUG: nomes que o products/search devolveu (top 8)
  candidateOptions: CandidateOption[]; // pra desempate de 1 clique quando confianca baixa
  demandScore: number;
  competitionScore: number;
  marginScore: number;
  score: number;
  verdict: "otima" | "boa" | "razoavel" | "fraca" | "sem_dados";
  notes: string[];
};

function norm(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function tokens(value: string) {
  // Mantem tokens com >=3 chars OU que tenham digito (numero de modelo: 17, 15, s26).
  return new Set(norm(value).split(/\s+/).filter((w) => w.length >= 3 || /\d/.test(w)));
}
function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}
function round2(n: number) {
  return Number(n.toFixed(2));
}
// Custo pode vir numero (do rawRow ja persistido) ou texto da planilha
// ("90", "90,50", "1.234,56"). Decimal por virgula; ponto = milhar quando ha virgula.
function parseCostValue(v: any): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  let s = String(v).replace(/[^\d.,-]/g, "").trim();
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Palavras/frases de ACESSORIO: se aparecem no titulo do candidato mas NAO na
// busca, e quase certo que e um acessorio (capa, carregador, pelicula...) e nao o produto.
const ACCESSORY_WORDS = [
  "capa", "capinha", "case", "pelicula", "película", "vidro temperado", "folhas de vidro",
  "pelicula de vidro", "temperado", "lamina", "laminas", "carregador", "power bank", "powerbank",
  "cabo", "fonte", "adaptador", "suporte", "protetor", "kit", "fone", "bateria externa", "skin",
  "pulseira", "carteira", "bolsa", "estojo", "caixa de som", "flip", "aro", "anel magsafe"
];

function isAccessoryTitle(title: string, qNorm: string) {
  const low = norm(title);
  return ACCESSORY_WORDS.some((w) => low.includes(w) && !qNorm.includes(w));
}

// Tokens que parecem UNIDADE/armazenamento (128gb, 750ml, 80fls...) - NAO sao
// identificador de modelo, entao nao entram na checagem de "modelo certo".
function isUnitToken(t: string) {
  return /^\d+(gb|mb|tb|ml|kg|mah|cm|mm|pol|fls|w|v|hz|k|g|l)$/.test(t);
}
// Tokens CRITICOS = numero/codigo de modelo (17, s26, a54...) - precisam bater
// pra ser o mesmo produto. Exclui unidades.
function criticalTokens(name: string) {
  return [...tokens(name)].filter((t) => /\d/.test(t) && !isUnitToken(t));
}

// Escolhe o melhor produto de catalogo: prioriza MESMO dominio (domain_discovery),
// penaliza acessorios e exige os tokens de MODELO; desempata pela relevancia do ML.
function pickBest(results: any[], name: string, domainId: string | null, critical: string[]) {
  const wanted = tokens(name);
  const qNorm = norm(name);
  let best: any = null;
  let bestScore = -Infinity;
  let bestOverlap = 0;
  let bestDomain = false;
  let bestAccessory = false;
  let bestMissing: string[] = critical;
  results.forEach((r, index) => {
    const title = String(r?.name ?? "");
    const cand = tokens(title);
    let overlap = 0;
    for (const t of wanted) if (cand.has(t)) overlap++;
    let score = overlap * 100 - index;

    const sameDomain = Boolean(domainId && r?.domain_id && String(r.domain_id) === String(domainId));
    if (domainId && r?.domain_id) score += sameDomain ? 60 : -50;

    const accessory = isAccessoryTitle(title, qNorm);
    if (accessory) score -= 80;

    const missing = critical.filter((t) => !cand.has(t));
    score -= missing.length * 90; // faltar token de modelo derruba forte

    if (score > bestScore) {
      bestScore = score;
      best = r;
      bestOverlap = wanted.size ? overlap / wanted.size : 0;
      bestDomain = sameDomain;
      bestAccessory = accessory;
      bestMissing = missing;
    }
  });
  return { best, overlap: bestOverlap, sameDomain: bestDomain, isAccessory: bestAccessory, missingCritical: bestMissing };
}

// Mais vendidos de uma categoria (highlights) resolvidos a nome+dominio. Os
// lancamentos bestseller (iPhone 17, Galaxy S26...) aparecem aqui mesmo quando o
// products/search nao os retorna. Tudo cacheado (repete entre produtos do mesmo nicho).
async function categoryBestsellers(categoryId: string): Promise<Array<{ id: string; name: string; domain_id: string | null }>> {
  const highlights = await meliFetchCached(`https://api.mercadolibre.com/highlights/MLB/category/${categoryId}`);
  const content = Array.isArray((highlights.body as any)?.content) ? (highlights.body as any).content : [];
  const ids = content
    .filter((e: any) => e?.type === "PRODUCT" && e?.id)
    .slice(0, 14)
    .map((e: any) => String(e.id));
  const details = await Promise.all(ids.map((id: string) => meliFetchCached(`https://api.mercadolibre.com/products/${id}`)));
  return details
    .map((d, i) => (d.ok ? { id: ids[i], name: String((d.body as any)?.name ?? ""), domain_id: (d.body as any)?.domain_id ?? null } : null))
    .filter((x): x is { id: string; name: string; domain_id: string | null } => Boolean(x && x.name));
}

function emptyAnalysis(name: string, cost?: number | null): SourcingAnalysis {
  return {
    inputName: name,
    cost: cost != null && Number.isFinite(cost) && cost > 0 ? cost : null,
    matched: false,
    matchVia: null,
    matchConfidence: "baixa",
    catalogProductId: null,
    productName: null,
    productImage: null,
    categoryName: null,
    permalink: null,
    competitors: 0,
    priceMin: null,
    priceMedian: null,
    priceMax: null,
    freeShippingCount: 0,
    soldTotal: 0,
    soldMax: 0,
    highlightPosition: null,
    feeClassic: null,
    feePremium: null,
    netClassic: null,
    marginPct: null,
    trendsMatch: false,
    trends: [],
    hasData: false,
    candidates: [],
    candidateOptions: [],
    demandScore: 0,
    competitionScore: 0,
    marginScore: 0,
    score: 0,
    verdict: "sem_dados",
    notes: []
  };
}

// Preenche os SINAIS DE MERCADO (concorrencia, preco, comissao, demanda, score,
// veredito) de um produto de catalogo JA casado. Reaproveitado pelos dois caminhos
// de match (GTIN/planilha e fuzzy/nome). Muta e devolve `base`.
async function applyMarketSignals(base: SourcingAnalysis, catalogProductId: string, categoryIdIn: string | null): Promise<SourcingAnalysis> {
  let categoryId = categoryIdIn;

  // Detalhe do produto casado (nome + foto, pra conferir o match).
  const detail = await meliFetchCached(`https://api.mercadolibre.com/products/${catalogProductId}`);
  const dBody = detail.ok ? (detail.body as any) : null;
  if (dBody?.name) base.productName = dBody.name;
  if (!base.productImage) base.productImage = dBody?.pictures?.[0]?.secure_url ?? dBody?.pictures?.[0]?.url ?? null;
  if (!base.permalink) base.permalink = dBody?.permalink ?? `https://www.mercadolivre.com.br/p/${catalogProductId}`;

  // Concorrencia + faixa de preco.
  const pricing = await fetchCompetitorPricing(catalogProductId);
  const competitors = pricing?.count ?? 0;
  const median = pricing?.median ?? null;
  base.competitors = competitors;
  base.priceMin = pricing?.min ?? null;
  base.priceMedian = median;
  base.priceMax = pricing?.max ?? null;
  base.freeShippingCount = pricing?.freeShippingCount ?? 0;
  base.soldTotal = pricing?.soldTotal ?? 0;
  base.soldMax = pricing?.soldMax ?? 0;
  base.hasData = competitors > 0 && median != null;

  // Posicao nos MAIS VENDIDOS da categoria (sinal forte de "vende bastante").
  if (categoryId) {
    try {
      const h = await meliFetchCached(`https://api.mercadolibre.com/highlights/MLB/category/${categoryId}`);
      const content = Array.isArray((h.body as any)?.content) ? (h.body as any).content : [];
      const entry = content.find((e: any) => String(e?.id) === catalogProductId);
      base.highlightPosition = entry ? Number(entry.position) || null : null;
    } catch {
      /* ignora */
    }
  }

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

  const trends = categoryId ? await fetchCategoryTrends(categoryId) : [];
  base.trends = trends.slice(0, 8);
  const nameTokens = tokens(base.inputName);
  base.trendsMatch = trends.some((t) => {
    for (const w of tokens(t)) if (nameTokens.has(w)) return true;
    return false;
  });

  // --- Scores ---
  // DEMANDA: o ML NAO expoe sold_quantity pra nossa API, entao o sinal de demanda
  // mais confiavel e estar entre os MAIS VENDIDOS (highlightPosition). Pega o MAIOR
  // entre: vendas (se um dia vierem), ranking de mais vendidos, e proxy de concorrentes.
  const soldScore = base.soldTotal > 0 ? clamp((Math.log10(base.soldTotal + 1) / 3.5) * 100, 0, 100) : 0;
  const competitorProxy = clamp((Math.min(competitors, 25) / 25) * 70, 0, 70);
  const highlightDemand = base.highlightPosition ? clamp(100 - (base.highlightPosition - 1) * 4, 35, 100) : 0;
  const trendsBonus = base.trendsMatch ? 5 : 0;
  base.demandScore = Math.round(clamp(Math.max(soldScore, highlightDemand, competitorProxy) + trendsBonus, 0, 100));
  base.competitionScore = competitors === 0 ? 0 : competitors <= 15 ? 100 : Math.max(0, Math.round(100 - (competitors - 15) * 3));
  const marginBase = base.cost && median ? ((base.netClassic ?? 0) - base.cost) / median : median && base.netClassic != null ? base.netClassic / median : 0;
  base.marginScore = Math.round(clamp(marginBase * 100 * (base.cost ? 2 : 1), 0, 100));
  base.score = Math.round(0.4 * base.demandScore + 0.25 * base.competitionScore + 0.35 * base.marginScore);

  // --- Veredito (claro p/ o usuario) ---
  const notes: string[] = [];
  if (!base.hasData) {
    base.verdict = "sem_dados";
    notes.push("Esse produto de catalogo nao tem concorrentes/preco ativos - nao da pra avaliar bem. Confira se o produto acima e mesmo o que voce buscou.");
  } else {
    base.verdict = base.score >= 70 ? "otima" : base.score >= 50 ? "boa" : base.score >= 30 ? "razoavel" : "fraca";
    if (base.soldTotal > 0) notes.push(`≈ ${base.soldTotal.toLocaleString("pt-BR")} vendidos nos anuncios desse produto` + (base.soldMax ? ` (mais vendido: ${base.soldMax.toLocaleString("pt-BR")})` : ""));
    if (base.highlightPosition) notes.push(`Esta entre os mais vendidos da categoria (posicao ${base.highlightPosition})`);
    notes.push(`${competitors} concorrente(s)` + (median ? ` · mediana R$ ${median.toFixed(2)}` : ""));
    if (base.netClassic != null) notes.push(`Sobra R$ ${base.netClassic.toFixed(2)} apos a comissao` + (base.marginPct != null ? ` · margem ${base.marginPct.toFixed(0)}% sobre o custo` : ""));
    if (base.trendsMatch) notes.push("Aparece nas buscas em alta da categoria");
    if (competitors > 30) notes.push("Mercado saturado (muitos vendedores)");
    if (base.soldTotal === 0) notes.push("Vendas nao expostas pela API para este produto - demanda estimada por concorrencia.");
  }
  if (base.matchVia === "gtin") notes.push("Casado pelo codigo de barras (GTIN) - match confiavel.");
  if (base.matchConfidence === "baixa") notes.push("Match de baixa confianca - o produto encontrado pode nao ser o certo. Use a opcao de escolher o anuncio.");
  base.notes = [...notes, ...base.notes];

  return base;
}

// === Caminho 1: por NOME (fuzzy). Testador de 1 produto + fallback sem GTIN. ===
export async function analyzeSourcingProduct(inputName: string, cost?: number | null): Promise<SourcingAnalysis> {
  const name = String(inputName || "").trim();
  const base = emptyAnalysis(name, cost);
  if (!name) return { ...base, notes: ["Informe o nome do produto."] };

  const [discovery, search] = await Promise.all([
    meliFetchCached("https://api.mercadolibre.com/sites/MLB/domain_discovery/search", { query: { q: name, limit: 1 } }),
    meliFetchCached("https://api.mercadolibre.com/products/search", { query: { status: "active", site_id: "MLB", q: name } })
  ]);
  const discTop = Array.isArray(discovery.body) ? (discovery.body as any[])[0] : null;
  let categoryId: string | null = discTop?.category_id ?? null;
  base.categoryName = discTop?.category_name ?? null;
  const domainId: string | null = discTop?.domain_id ?? null;

  const results = Array.isArray((search.body as any)?.results) ? (search.body as any).results : [];
  const critical = criticalTokens(name);
  let pool = results;
  let pick = pickBest(pool, name, domainId, critical);
  let wrongModel = critical.length > 0 && pick.missingCritical.length === critical.length;

  // FALLBACK: products/search (catalogo) e fuzzy e as vezes nao retorna o modelo
  // certo (ex.: iPhone 17 -> so vem 15/16). Tenta os MAIS VENDIDOS da categoria,
  // onde lancamentos bestseller aparecem. Junta os dois pools e re-escolhe.
  if ((!pick.best || pick.isAccessory || wrongModel) && categoryId) {
    const bestsellers = await categoryBestsellers(categoryId);
    if (bestsellers.length) {
      const seen = new Set(results.map((r: any) => String(r?.id ?? "")));
      pool = [...results, ...bestsellers.filter((b) => !seen.has(b.id))];
      const repick = pickBest(pool, name, domainId, critical);
      if (repick.best) {
        pick = repick;
        wrongModel = critical.length > 0 && pick.missingCritical.length === critical.length;
      }
    }
  }
  base.candidates = pool.slice(0, 8).map((r: any) => String(r?.name ?? "")).filter(Boolean);
  base.candidateOptions = pool
    .slice(0, 8)
    .filter((r: any) => r?.id && r?.name)
    .map((r: any) => ({
      id: String(r.id),
      name: String(r.name),
      thumbnail: r?.pictures?.[0]?.secure_url ?? r?.pictures?.[0]?.url ?? null,
      via: "nome" as const,
      score: 0,
      categoryId: r?.category_id ? String(r.category_id) : categoryId
    }));

  const { best, sameDomain, isAccessory, missingCritical } = pick;
  const catalogProductId = best?.id ? String(best.id) : null;
  if (!catalogProductId || isAccessory || wrongModel) {
    const closest = best?.name ? ` O mais proximo foi “${String(best.name)}”.` : "";
    const why = !catalogProductId
      ? `Nao encontrei “${name}” no catalogo do Mercado Livre. Tente marca + modelo.`
      : isAccessory
        ? `So encontrei ACESSORIOS para “${name}”, nao o produto em si.${closest} Pode ser um modelo muito novo ou que ainda nao esta no catalogo do ML.`
        : `Nao encontrei o modelo “${name}” no catalogo do ML.${closest} Provavelmente e um lancamento ainda sem catalogo/concorrentes la.`;
    return { ...base, notes: [why] };
  }

  base.matched = true;
  base.matchVia = "nome";
  base.catalogProductId = catalogProductId;
  if (best?.category_id) categoryId = String(best.category_id);
  base.matchConfidence = missingCritical.length === 0 && sameDomain ? "alta" : missingCritical.length === 0 || sameDomain ? "media" : "baixa";

  return applyMarketSignals(base, catalogProductId, categoryId);
}

// === Caminho 2: por PLANILHA (GTIN primeiro). Lote do sourcing. ===
// Reusa a maquina de lookup da importacao: busca por codigo de barras
// (product_identifier) e so cai no nome quando nao ha GTIN. Match por GTIN = alta
// confianca. `opts.forceCatalogId` pula o match e analisa um catalogo escolhido a
// mao (desempate via pick-list).
export async function analyzeSourcingRow(
  row: Record<string, any>,
  opts?: { forceCatalogId?: string; forceCategoryId?: string | null }
): Promise<SourcingAnalysis> {
  const normalized = normalizeSpreadsheetRow(row);
  const name = normalized.Nome || String(row?.Nome ?? "").trim();
  const costRaw = row?.cost ?? row?.Custo ?? row?.["Custo (R$)"] ?? row?.["Custo do produto"] ?? row?.["Preco de Custo"];
  const cost = parseCostValue(costRaw);
  const base = emptyAnalysis(name, cost);

  // Desempate manual: catalogo escolhido pelo usuario na pick-list.
  if (opts?.forceCatalogId) {
    base.matched = true;
    base.matchVia = normalized.gtin ? "gtin" : "nome";
    base.matchConfidence = "alta"; // o humano confirmou
    base.catalogProductId = opts.forceCatalogId;
    return applyMarketSignals(base, opts.forceCatalogId, opts.forceCategoryId ?? null);
  }

  if (!name && !normalized.gtin) return { ...base, notes: ["Informe nome ou codigo de barras do produto."] };

  // Match via lookup da importacao (GTIN -> nome). Mesma logica/score da curadoria.
  const bundle = buildMlLookupRequest(row);
  const ml = await executeMlLookup(bundle as any);
  const payload = resolveMlLookupToImportPayload(row, ml as any);

  base.categoryName = payload?.categoria_prevista?.category_name || null;

  const gtinCands: any[] = Array.isArray(payload?.busca_produto_por_gtin) ? payload.busca_produto_por_gtin : [];
  const nameCands: any[] = Array.isArray(payload?.busca_produto_por_nome) ? payload.busca_produto_por_nome : [];
  const seen = new Set<string>();
  base.candidateOptions = [...gtinCands, ...nameCands]
    .filter((c) => c?.id && c?.name && !seen.has(String(c.id)) && seen.add(String(c.id)))
    .slice(0, 8)
    .map((c) => ({
      id: String(c.id),
      name: String(c.name),
      thumbnail: c?.pictures?.[0]?.secure_url ?? c?.pictures?.[0]?.url ?? c?.thumbnail ?? null,
      via: gtinCands.includes(c) ? ("gtin" as const) : ("nome" as const),
      score: Number(c?.score ?? 0),
      categoryId: c?.category_id ? String(c.category_id) : payload?.categoria_prevista?.category_id || null
    }));
  base.candidates = base.candidateOptions.map((c) => c.name);

  const prodCat: any = payload?.produto_catalogo;
  const chosen: any = prodCat && prodCat.id ? prodCat : null;
  const catalogProductId = chosen?.id ? String(chosen.id) : null;

  if (!catalogProductId) {
    // Sem GTIN ou GTIN nao bateu e o nome nao casou no lookup: cai no matcher fuzzy
    // (que tem o fallback dos mais vendidos), preservando os candidatos ja achados.
    const fuzzy = await analyzeSourcingProduct(name, base.cost);
    if (fuzzy.matched) return fuzzy;
    return { ...fuzzy, candidateOptions: base.candidateOptions.length ? base.candidateOptions : fuzzy.candidateOptions };
  }

  const matches: string[] = Array.isArray(chosen?.matches) ? chosen.matches : [];
  const gtinExact = matches.includes("gtin_match");
  const rawConfidence = String(payload?.nivel_confianca ?? chosen?.nivel_confianca ?? "baixa");
  base.matched = true;
  base.matchVia = gtinExact ? "gtin" : "nome";
  base.matchConfidence = gtinExact ? "alta" : rawConfidence === "alta" ? "alta" : rawConfidence === "media" ? "media" : "baixa";
  base.catalogProductId = catalogProductId;
  base.productName = chosen?.name ?? name;
  base.productImage = chosen?.pictures?.[0]?.secure_url ?? chosen?.pictures?.[0]?.url ?? chosen?.thumbnail ?? null;

  const categoryId = chosen?.category_id ?? payload?.categoria_prevista?.category_id ?? null;
  return applyMarketSignals(base, catalogProductId, categoryId ? String(categoryId) : null);
}
