import { toJsonString } from "@/lib/json";
import { getMlConnectionStatus, meliFetch, meliFetchCached } from "@/lib/meli-client";
import { prisma } from "@/lib/prisma";
import { lookupShippingCost, parseSellerReputation } from "@/lib/shipping-tables";
import { normalizeFreeShippingPreference, resolveBuyerFreeShipping, type FreeShippingPreference } from "@/lib/pricing-shipping-policy";
import { parseBrazilianNumber } from "@/lib/utils";
import { resolveCompetitorSource, type LinkedCompetitorSource } from "@/lib/pricing-competitor-source";
import { validateCatalogCandidates, type CatalogCandidate } from "@/lib/pricing-catalog-validation";

export type PricingInputRow = Record<string, unknown>;

export type PricingCalculationResult = {
  sku?: string;
  productName: string;
  categoryId?: string;
  categoryName?: string;
  catalogProductId?: string;
  cost: number | null;
  currentPrice: number | null;
  suggestedPrice: number | null;
  competitorAverage: number | null;
  competitorMin: number | null;
  competitorMax: number | null;
  competitorCount: number;
  marketplaceFeePercent: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  buyerFreeShipping: boolean;
  taxPercent: number | null;
  extraFixedFee: number | null;
  extraPercent: number | null;
  desiredMarginPercent: number | null;
  differenceAmount: number | null;
  differencePercent: number | null;
  competitivenessStatus: string;
  listingTypeId: string;
  rawInput: string;
  rawMarketplaceFee: string | null;
  competitors: PricingCompetitorInput[];
  error?: string;
  status: "ok" | "error";
};

export type PricingCompetitorInput = {
  competitorSelectionId?: string;
  mlItemId?: string;
  sellerId?: string;
  title?: string;
  price?: number | null;
  permalink?: string;
  imageUrl?: string;
  categoryId?: string;
  freeShipping?: boolean;
  listingTypeId?: string;
  isValidForPricing?: boolean;
  reviewStatus?: string;
  suspectReason?: string;
  rawData?: string;
};

export type PricingCalculationOptions = {
  curatedCompetitors?: PricingCompetitorInput[];
  suppressAutomaticCompetitors?: boolean;
};

type MlPricingResponse = {
  categoryDiscovery?: any[];
  productByGtin?: { results?: any[] };
  productByName?: { results?: any[] };
  competitorsByName?: { results?: any[] };
  listingPrices?: any[];
  marketplaceFees?: any[];
  errors?: any[];
};

export async function calculatePricingForRow(
  row: PricingInputRow,
  webhookUrl: string | null,
  productReviewId?: string,
  options?: PricingCalculationOptions
): Promise<PricingCalculationResult> {
  const normalized = normalizePricingRow(row);
  if (!normalized.productName) {
    return errorResult(row, "Produto sem nome.");
  }
  if (normalized.cost === null) {
    return errorResult(row, `Produto "${normalized.productName}" sem custo valido.`);
  }

  const basePrice = normalized.currentPrice ?? Math.max(normalized.cost * 2, 10);
  const firstLookup = await executeMlLookup(webhookUrl, {
    action: "ml_pricing_lookup",
    route: "pricing_catalog_and_fee",
    input: {
      RowId: normalized.sku || normalized.productName,
      sku: normalized.sku,
      site_id: "MLB",
      Nome: normalized.productName,
      query: normalized.productName,
      price: basePrice,
      category_id: normalized.categoryId
    },
    requests: {
      categoryDiscovery: {
        method: "GET",
        url: "https://api.mercadolibre.com/sites/MLB/domain_discovery/search",
        query: { q: normalized.productName, limit: 3 }
      },
      productByName: {
        method: "GET",
        url: "https://api.mercadolibre.com/products/search",
        query: { status: "active", site_id: "MLB", q: normalized.productName }
      },
      productByGtin: normalized.gtin
        ? {
            method: "GET",
            url: "https://api.mercadolibre.com/products/search",
            query: { status: "active", site_id: "MLB", product_identifier: normalized.gtin }
          }
        : null,
      listingPrices: normalized.categoryId
        ? {
            method: "GET",
            url: "https://api.mercadolibre.com/sites/MLB/listing_prices",
            query: { price: basePrice, category_id: normalized.categoryId }
          }
        : null
    }
  });

  const category = chooseCategory(firstLookup, normalized.categoryId);
  const domainLookup = category?.domain_id
    ? await fetchDomainCatalogLookup(webhookUrl, normalized, category.domain_id)
    : null;
  const lookupResponses = domainLookup ? [firstLookup, domainLookup] : [firstLookup];
  const rankedCandidates = rankCatalogProducts(normalized.productName, category?.domain_id, lookupResponses, normalized.brand).slice(0, 3);
  const hasCuratedCompetitors = options?.curatedCompetitors !== undefined;
  const suppressAutomaticCompetitors = options?.suppressAutomaticCompetitors === true;
  const catalogProducts = hasCuratedCompetitors || suppressAutomaticCompetitors
    ? []
    : await resolveCatalogProducts({
      productReviewId,
      productName: normalized.productName,
      brand: normalized.brand,
      rankedCandidates
    });
  const catalogProductId = catalogProducts[0]?.id || catalogProducts[0]?.catalog_product_id;
  const competitorSource = hasCuratedCompetitors
    ? options!.curatedCompetitors!.map((competitor) => ({ ...competitor }))
    : suppressAutomaticCompetitors
      ? []
      : await fetchCompetitors(webhookUrl, normalized, catalogProducts);
  const uniqueSourceCompetitors = uniqueCompetitors(competitorSource);
  const competitors = hasCuratedCompetitors
    ? uniqueSourceCompetitors
    : uniqueSourceCompetitors.slice(0, 30);
  const categoryId = normalized.categoryId || category?.category_id || firstProduct(domainLookup || firstLookup)?.category_id || firstCompetitorCategoryId(competitors);
  const categoryName = normalized.categoryName || category?.category_name;

  let initialFeeLookup = firstLookup;
  if (categoryId && !(Array.isArray(firstLookup.listingPrices) && firstLookup.listingPrices.length)) {
    initialFeeLookup = await executeMlLookup(webhookUrl, {
      action: "ml_pricing_lookup",
      route: "pricing_fee",
      input: { RowId: normalized.sku || normalized.productName, site_id: "MLB", price: basePrice, category_id: categoryId },
      requests: {
        listingPrices: {
          method: "GET",
          url: "https://api.mercadolibre.com/sites/MLB/listing_prices",
          query: { price: basePrice, category_id: categoryId }
        }
      }
    });
  }

  const competitorPrices = competitors.filter((item) => item.isValidForPricing !== false).map((item) => item.price).filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
  const competitorAverage = average(competitorPrices);
  const competitorMin = competitorPrices.length ? Math.min(...competitorPrices) : null;
  const competitorMax = competitorPrices.length ? Math.max(...competitorPrices) : null;

  const listingTypeId = normalized.listingTypeId;
  const pricingFee = await resolveSuggestedPriceWithIteratedFee({
    webhookUrl,
    rowId: normalized.sku || normalized.productName,
    categoryId,
    basePrice,
    normalized,
    initialFeeLookup,
    listingTypeId
  });
  const selectedFee = pricingFee.selectedFee;
  const marketplaceFeePercent = numberOrNull(selectedFee?.sale_fee_details?.percentage_fee ?? selectedFee?.percentage_fee);
  const marketplaceFeeAmountAtBase = pricingFee.marketplaceFeeAmountAtPrice;
  const missingMarketplaceFee = !selectedFee || (marketplaceFeePercent === null && marketplaceFeeAmountAtBase === null);
  const fixedFeeAmount = numberOrNull(selectedFee?.sale_fee_details?.fixed_fee ?? selectedFee?.listing_fee_details?.fixed_fee ?? 0) ?? 0;
  const suggestedPrice = missingMarketplaceFee ? null : pricingFee.suggestedPrice;
  // pricingFee.shippingCostAmount ja resolve real -> estimativa por peso -> manual,
  // aplicando so quando o preco >= R$79. Antes isto so era usado se houvesse peso,
  // ignorando o custo de envio real (bug do "envio R$0" em produtos >= R$79).
  const resolvedShippingCost = pricingFee.shippingCostAmount;

  const referencePrice = normalized.currentPrice ?? suggestedPrice;
  const differenceAmount = referencePrice !== null && competitorAverage !== null ? referencePrice - competitorAverage : null;
  const differencePercent = differenceAmount !== null && competitorAverage ? (differenceAmount / competitorAverage) * 100 : null;

  return {
    sku: normalized.sku,
    productName: normalized.productName,
    categoryId,
    categoryName,
    catalogProductId,
    cost: normalized.cost,
    currentPrice: normalized.currentPrice,
    suggestedPrice,
    competitorAverage,
    competitorMin,
    competitorMax,
    competitorCount: competitorPrices.length,
    marketplaceFeePercent,
    marketplaceFeeAmount: suggestedPrice !== null && marketplaceFeePercent !== null ? (suggestedPrice * marketplaceFeePercent) / 100 + fixedFeeAmount : marketplaceFeeAmountAtBase,
    fixedFeeAmount,
    shippingCostAmount: resolvedShippingCost,
    buyerFreeShipping: pricingFee.buyerFreeShipping,
    taxPercent: normalized.taxPercent,
    extraFixedFee: normalized.extraFixedFee,
    extraPercent: normalized.extraPercent,
    desiredMarginPercent: normalized.desiredMarginPercent,
    differenceAmount,
    differencePercent,
    competitivenessStatus: suppressAutomaticCompetitors && competitorPrices.length === 0
      ? "Sem concorrentes atualizados"
      : missingMarketplaceFee
        ? "Taxa ML nao encontrada"
        : classifyCompetitiveness(differencePercent, competitorPrices.length),
    listingTypeId: selectedFee?.listing_type_id || listingTypeId,
    rawInput: toJsonString(row) || "{}",
    rawMarketplaceFee: selectedFee ? toJsonString({ selectedFee, iterations: pricingFee.iterations }) : null,
    competitors,
    error: missingMarketplaceFee ? "Taxa do Mercado Livre nao encontrada para a categoria/tipo de anuncio. Preco sugerido nao calculado." : undefined,
    status: missingMarketplaceFee ? "error" : "ok"
  };
}

function normalizePricingRow(row: PricingInputRow) {
  const productName = stringValue(row["Nome do Produto"] ?? row.Produto ?? row.Nome ?? row.nome ?? row.productName);
  const sku = stringValue(row["Código SKU"] ?? row.SKU ?? row.sku ?? row.Codigo ?? row.codigo);
  const listingTypeText = normalizeText(row["Tipo de Anúncio"] ?? row["Tipo de anuncio"] ?? row.listingType ?? row.tipoAnuncio);
  return {
    productName,
    sku,
    gtin: stringValue(row["GTIN/EAN (Código de Barras)"] ?? row.GTIN ?? row.EAN ?? row.gtin),
    brand: stringValue(row["Marca do produto"] ?? row.Marca ?? row.marca ?? row.brand),
    categoryId: stringValue(row["Categoria ML"] ?? row.category_id ?? row.categoryId),
    categoryName: stringValue(row["Categoria do produto"] ?? row.Categoria ?? row.categoryName),
    cost: parseBrazilianNumber(row.Custo ?? row.custo ?? row["Custo do produto"] ?? row["Preço de Custo"]),
    currentPrice: parseBrazilianNumber(row["Preço Atual"] ?? row["Preco Atual"] ?? row.Preço ?? row.Preco ?? row.price),
    taxPercent: parsePercent(row["Imposto %"] ?? row.Imposto ?? row.imposto),
    extraFixedFee: parseBrazilianNumber(row["Taxa extra fixa"] ?? row["Taxa Extra Fixa"] ?? row.extraFixedFee) ?? 0,
    extraPercent: parsePercent(row["Taxa extra %"] ?? row["Taxa Extra %"] ?? row.extraPercent),
    shippingCostAmount: parseBrazilianNumber(row["Custo frete gratis"] ?? row["Custo Frete Gratis"] ?? row["Custo frete grátis"] ?? row["Custo Frete Grátis"] ?? row.shippingCostAmount) ?? 0,
    desiredMarginPercent: parsePercent(row["Margem desejada %"] ?? row["Margem Desejada %"] ?? row.Margem ?? row.margem),
    listingTypeId: listingTypeText.includes("premium") || listingTypeText.includes("gold_pro") ? "gold_pro" : "gold_special",
    freeShippingPreference: normalizeFreeShippingPreference(row["Frete grátis"] ?? row["Frete gratis"] ?? row.freeShippingPreference),
    sellerReputation: parseSellerReputation(row["Reputacao vendedor"] ?? row["Reputação vendedor"] ?? row.sellerReputation),
    productWeightG: parseBrazilianNumber(row["Peso (g)"] ?? row["Peso g"] ?? row["Peso padrao g"] ?? row["Peso padrão (g)"] ?? row.productWeightG)
  };
}

async function resolveSuggestedPriceWithIteratedFee(input: {
  webhookUrl: string | null;
  rowId?: string;
  categoryId?: string;
  basePrice: number;
  normalized: ReturnType<typeof normalizePricingRow>;
  initialFeeLookup: MlPricingResponse;
  listingTypeId: string;
}) {
  let price = input.basePrice;
  let feeLookup = input.initialFeeLookup;
  let selectedFee = selectListingPrice(feeLookup.listingPrices || feeLookup.marketplaceFees || [], input.listingTypeId);
  const iterations: Array<{
    price: number;
    suggestedPrice: number | null;
    marketplaceFeePercent: number | null;
    fixedFeeAmount: number | null;
    marketplaceFeeAmount: number | null;
    shippingCostAmount: number;
    buyerFreeShipping: boolean;
    selectedFee: any;
  }> = [];

  for (let index = 0; index < 4; index++) {
    if (index > 0 && input.categoryId) {
      feeLookup = await executeMlLookup(input.webhookUrl, {
        action: "ml_pricing_lookup",
        route: "pricing_fee_iteration",
        input: { RowId: input.rowId, site_id: "MLB", price, category_id: input.categoryId, iteration: index + 1 },
        requests: {
          listingPrices: {
            method: "GET",
            url: "https://api.mercadolibre.com/sites/MLB/listing_prices",
            query: { price, category_id: input.categoryId }
          }
        }
      });
      selectedFee = selectListingPrice(feeLookup.listingPrices || feeLookup.marketplaceFees || [], input.listingTypeId);
    }

    const marketplaceFeePercent = numberOrNull(selectedFee?.sale_fee_details?.percentage_fee ?? selectedFee?.percentage_fee);
    const marketplaceFeeAmountAtPrice = numberOrNull(selectedFee?.sale_fee_amount ?? selectedFee?.sale_fee_details?.gross_amount);
    const fixedFeeAmount = numberOrNull(selectedFee?.sale_fee_details?.fixed_fee ?? selectedFee?.listing_fee_details?.fixed_fee ?? 0) ?? 0;
    // Custo de envio = TABELA oficial do ML (lib/shipping-tables), por peso x
    // faixa de preco x reputacao. So incide quando o frete gratis e obrigatorio
    // (preco >= R$79). Precisa do peso (coluna "Peso (g)" ou peso padrao do form);
    // sem peso, cai no valor manual. NAO e frete/CEP.
    const buyerFreeShipping = resolveBuyerFreeShipping(input.normalized.freeShippingPreference, price);
    const shippingCostAmount = buyerFreeShipping && input.normalized.productWeightG !== null
      ? lookupShippingCost(input.normalized.productWeightG / 1000, price, input.normalized.sellerReputation)
      : buyerFreeShipping
        ? (input.normalized.shippingCostAmount ?? 0)
        : 0;

    const suggestedPrice = selectedFee ? calculateSuggestedPrice({
      cost: input.normalized.cost ?? 0,
      taxPercent: input.normalized.taxPercent,
      extraFixedFee: input.normalized.extraFixedFee,
      extraPercent: input.normalized.extraPercent,
      desiredMarginPercent: input.normalized.desiredMarginPercent,
      marketplaceFeePercent,
      marketplaceFeeAmountAtBase: marketplaceFeeAmountAtPrice,
      basePrice: price,
      fixedFeeAmount,
      shippingCostAmount
    }) : null;

    iterations.push({ price, suggestedPrice, marketplaceFeePercent, fixedFeeAmount, marketplaceFeeAmount: marketplaceFeeAmountAtPrice, shippingCostAmount, buyerFreeShipping, selectedFee });

    if (suggestedPrice === null || Math.abs(suggestedPrice - price) < 0.01) {
      return { selectedFee, suggestedPrice, marketplaceFeeAmountAtPrice, shippingCostAmount, buyerFreeShipping, iterations };
    }

    price = suggestedPrice;
  }

  const validIterations = iterations.filter((iteration) => typeof iteration.suggestedPrice === "number");
  const chosen = validIterations.length
    ? validIterations.reduce((best, item) => (item.suggestedPrice! > best.suggestedPrice! ? item : best), validIterations[0])
    : iterations[iterations.length - 1];

  return {
    selectedFee: chosen?.selectedFee ?? selectedFee,
    suggestedPrice: chosen?.suggestedPrice ?? null,
    marketplaceFeeAmountAtPrice: chosen?.marketplaceFeeAmount ?? null,
    shippingCostAmount: chosen?.shippingCostAmount ?? 0,
    buyerFreeShipping: chosen?.buyerFreeShipping ?? false,
    iterations
  };
}

async function fetchCompetitors(webhookUrl: string | null, normalized: ReturnType<typeof normalizePricingRow>, catalogProducts: any[]) {
  const competitors: PricingCompetitorInput[] = [];
  for (const product of catalogProducts.slice(0, 3)) {
    const id = product.id || product.catalog_product_id;
    if (!id) continue;
    const productTitle = stringValue(product.name);
    const matchSuspectReason = product.__pricingMatchStrict ? undefined : "Baixa similaridade com o produto; revisar manualmente";

    const response = await executeMlLookup(webhookUrl, {
      action: "ml_pricing_lookup",
      route: "pricing_competitors",
      input: { RowId: normalized.sku || normalized.productName, site_id: "MLB", Nome: normalized.productName, catalog_product_id: id },
      requests: {
        competitorsByName: {
          method: "GET",
          url: `https://api.mercadolibre.com/products/${id}/items`,
          query: { limit: 50 }
        }
      }
    });
    competitors.push(
      ...(response.competitorsByName?.results || [])
        .map((item) => mapCompetitor(item, productTitle, firstPictureUrl(product), normalized.productName, matchSuspectReason))
    );
  }

  return competitors.filter((item) => typeof item.price === "number" && item.price > 0);
}

async function fetchDomainCatalogLookup(
  webhookUrl: string | null,
  normalized: ReturnType<typeof normalizePricingRow>,
  domainId: string
) {
  const queries = buildCatalogSearchQueries(normalized.productName || "");
  return executeMlLookup(webhookUrl, {
    action: "ml_pricing_lookup",
    route: "pricing_domain_catalog",
    input: {
      RowId: normalized.sku || normalized.productName,
      sku: normalized.sku,
      site_id: "MLB",
      Nome: normalized.productName,
      query: normalized.productName,
      domain_id: domainId
    },
    requests: Object.fromEntries(queries.map((query, index) => [
      index === 0 ? "productByName" : `productByNameVariant${index}`,
      {
        method: "GET",
        url: "https://api.mercadolibre.com/products/search",
        query: { status: "active", site_id: "MLB", q: query, domain_id: domainId }
      }
    ]))
  });
}

function uniqueCompetitors(competitors: PricingCompetitorInput[]) {
  const seen = new Set<string>();
  return competitors.filter((item) => {
    const key = item.mlItemId || `${item.title}-${item.price}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildCatalogSearchQueries(productName: string) {
  const normalized = normalizeText(productName);
  const withoutMeasures = removeMeasureTokens(normalized);
  const tokens = searchableTokens(productName);
  const anchors = tokens.filter((token) => isAnchorToken(token));
  const queries = [
    productName,
    withoutMeasures,
    anchors.slice(0, 4).join(" "),
    tokens.slice(0, 4).join(" "),
    anchors.slice(0, 3).join(" ")
  ];

  return uniqueStrings(queries)
    .map((query) => query.trim())
    .filter((query) => query && query.split(" ").length >= 2)
    .slice(0, 6);
}

function removeMeasureTokens(value: string) {
  return value
    .replace(/\b\d+(?:[.,]\d+)?\s*(mm|cm|m|kg|g|w|v|uf|µf)\b/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueStrings(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = normalizeText(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type MlRequestSpec = { method?: string; url: string; query?: Record<string, unknown> } | null;

// Executa as requests direto na API do ML (token do app). Se nao houver conexao OAuth,
// cai no webhook n8n legado para nao quebrar instalacoes antigas.
async function executeMlLookup(webhookUrl: string | null, payload: { requests: Record<string, MlRequestSpec>; [key: string]: unknown }): Promise<MlPricingResponse> {
  const connection = await getMlConnectionStatus();
  if (!connection.connected) {
    if (webhookUrl) return callPricingWebhook(webhookUrl, payload);
    throw new Error("Mercado Livre nao conectado. Abra /api/ml/oauth/start para autorizar o app.");
  }

  const out: MlPricingResponse = { errors: [] };
  for (const [key, spec] of Object.entries(payload.requests || {})) {
    if (!spec || !spec.url) continue;
    const query = Object.fromEntries(
      Object.entries(spec.query || {}).map(([name, value]) => [name, value as string | number | boolean | null | undefined])
    );
    const cacheable = key === "categoryDiscovery" || key === "listingPrices";
    const response = cacheable
      ? await meliFetchCached(spec.url, { query })
      : await meliFetch(spec.url, { query });

    const bucket = key.replace(/Variant\d+$/, "") as keyof MlPricingResponse;
    if (!response.ok) {
      // 404 em products/{id}/items significa "sem anuncios ativos" — vazio, nao erro.
      const isNoWinners = response.status === 404 && /\/products\/.+\/items/.test(spec.url);
      if (!isNoWinners) {
        out.errors!.push({ key, status: response.status, error: response.body?.message || response.body?.error });
      }
      mergeLookupBucket(out, bucket, { results: [] });
      continue;
    }
    mergeLookupBucket(out, bucket, response.body);
  }
  return out;
}

function mergeLookupBucket(out: MlPricingResponse, bucket: keyof MlPricingResponse, body: any) {
  if (bucket === "categoryDiscovery" || bucket === "listingPrices" || bucket === "marketplaceFees") {
    const incoming = Array.isArray(body) ? body : body ? [body] : [];
    (out as any)[bucket] = [...((out as any)[bucket] || []), ...incoming];
    return;
  }
  const existing = (out as any)[bucket]?.results || [];
  const incoming = Array.isArray(body?.results) ? body.results : [];
  (out as any)[bucket] = { ...body, results: [...existing, ...incoming] };
}

async function callPricingWebhook(webhookUrl: string, payload: unknown): Promise<MlPricingResponse> {
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const text = await response.text();
    const body = safeJson(text);
    await logPricingWebhook(webhookUrl, payload, body, response.ok ? "success" : "error", response.status);
    if (!response.ok) {
      throw new Error(`Webhook precificacao retornou HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    return body;
  } catch (error) {
    await logPricingWebhook(webhookUrl, payload, null, "error", null, error instanceof Error ? error.message : "Erro desconhecido");
    throw error;
  }
}

async function logPricingWebhook(url: string, payload: unknown, response: unknown, status: string, statusCode?: number | null, error?: string) {
  try {
    await prisma.webhookLog.create({
      data: {
        type: "pricing_ml_lookup",
        url,
        direction: "outbound",
        payload: toJsonString(payload),
        response: response ? toJsonString(response) : null,
        status,
        statusCode,
        error
      }
    });
  } catch {
    // Logging must not block pricing.
  }
}

function calculateSuggestedPrice(input: {
  cost: number;
  taxPercent: number | null;
  extraFixedFee: number | null;
  extraPercent: number | null;
  desiredMarginPercent: number | null;
  marketplaceFeePercent: number | null;
  marketplaceFeeAmountAtBase: number | null;
  basePrice: number;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
}) {
  const marketplacePercent = input.marketplaceFeePercent ?? (
    input.marketplaceFeeAmountAtBase !== null && input.basePrice > 0 ? (input.marketplaceFeeAmountAtBase / input.basePrice) * 100 : 0
  );
  const percentTotal = marketplacePercent + (input.taxPercent ?? 0) + (input.extraPercent ?? 0) + (input.desiredMarginPercent ?? 0);
  const denominator = 1 - percentTotal / 100;
  if (denominator <= 0) return null;
  return roundMoney((input.cost + (input.extraFixedFee ?? 0) + (input.fixedFeeAmount ?? 0) + (input.shippingCostAmount ?? 0)) / denominator);
}

function selectListingPrice(listingPrices: any[], listingTypeId: string) {
  return listingPrices.find((item) => item?.listing_type_id === listingTypeId)
    || listingPrices.find((item) => item?.listing_type_id === "gold_special")
    || listingPrices[0]
    || null;
}

// Decide a fonte de candidatos de catalogo usada pra buscar concorrentes:
// 1. Sem productReviewId (fluxo avulso) -> comportamento atual, sem mudanca.
// 2. Vinculo ja CONFIRMADO na curadoria -> usa direto, pula a validacao por IA.
//    Se o vinculo estiver quebrado (item removido do ML), retorna vazio - NAO
//    cai pra busca heuristica (o vinculo confirmado e a fonte de verdade).
// 3. Vinculo fraco ou nenhum vinculo -> candidatos ranqueados (+ a semente do
//    vinculo fraco, se houver) passam pela validacao por IA antes de virarem
//    fonte de concorrentes.
export async function resolveCatalogProducts(params: {
  productReviewId?: string;
  productName: string;
  brand?: string;
  rankedCandidates: CatalogCandidate[];
}): Promise<CatalogCandidate[]> {
  if (!params.productReviewId) return params.rankedCandidates;

  const source = await resolveCompetitorSource(params.productReviewId);

  if (source?.skipAiValidation) {
    const confirmed = await resolveConfirmedCatalogEntry(source);
    return confirmed ? [confirmed] : [];
  }

  const seed = source ? candidateFromLinkedSource(source) : null;
  const candidates = dedupeCandidatesById(seed ? [seed, ...params.rankedCandidates] : params.rankedCandidates);
  return validateCatalogCandidates(params.productName, params.brand, candidates);
}

async function resolveConfirmedCatalogEntry(source: LinkedCompetitorSource): Promise<CatalogCandidate | null> {
  if (source.catalogProductId) {
    return { id: source.catalogProductId, name: source.title, __pricingMatchStrict: true };
  }
  if (!source.mlItemId) return null;
  const res = await meliFetch<{ catalog_product_id?: string; title?: string }>(`/items/${source.mlItemId}`);
  if (!res.ok || !res.body?.catalog_product_id) return null;
  return { id: res.body.catalog_product_id, name: res.body.title || source.title, __pricingMatchStrict: true };
}

function candidateFromLinkedSource(source: LinkedCompetitorSource): CatalogCandidate | null {
  if (!source.catalogProductId) return null;
  return { id: source.catalogProductId, name: source.title };
}

function dedupeCandidatesById(candidates: CatalogCandidate[]): CatalogCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const id = c.id || c.catalog_product_id;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function rankCatalogProducts(referenceTitle: string, preferredDomainId: string | undefined, responses: MlPricingResponse[], referenceBrand?: string) {
  const products = uniqueCatalogProductsFromResponses(responses);
  const normalizedReferenceBrand = normalizeText(referenceBrand);
  const scored = products
    .map((product) => {
      const title = stringValue(product.name);
      const score = titleMatchScore(referenceTitle, title);
      const domainBonus = preferredDomainId && product.domain_id === preferredDomainId ? 0.25 : 0;
      const brandAdjustment = brandMatchAdjustment(normalizedReferenceBrand, product);
      const strictMatch = isComparableTitle(referenceTitle, title) && brandAdjustment >= 0;
      return { product, score: score + domainBonus + brandAdjustment, strictMatch };
    })
    .sort((a, b) => b.score - a.score);

  const strictCandidates = scored.filter(({ product, score, strictMatch }) => {
    const sameDomain = preferredDomainId && product.domain_id === preferredDomainId;
    return strictMatch || (sameDomain && score >= 0.7);
  });

  // When strict filter yields nothing, fall back to top candidates so that competitors
  // are still fetched and shown in the review modal for manual approval via Chrome extension.
  const toUse = strictCandidates.length ? strictCandidates : scored.slice(0, 3);

  return toUse.map(({ product, score, strictMatch }) => ({
    ...product,
    __pricingMatchScore: score,
    __pricingMatchStrict: strictCandidates.length ? strictMatch : false
  }));
}

function uniqueCatalogProductsFromResponses(responses: MlPricingResponse[]) {
  const seen = new Set<string>();
  const products: any[] = [];
  for (const response of responses) {
    for (const product of [...(response.productByGtin?.results || []), ...(response.productByName?.results || [])]) {
      const id = product.id || product.catalog_product_id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      products.push(product);
    }
  }
  return products;
}

// Compara a marca da planilha com o atributo BRAND do produto de catalogo.
// Conflito de marca e o sinal mais forte de match errado (ex.: peca de carro vs peca de ar condicionado).
function brandMatchAdjustment(normalizedReferenceBrand: string, product: any) {
  if (!normalizedReferenceBrand) return 0;
  const attributes = Array.isArray(product?.attributes) ? product.attributes : [];
  const brandAttribute = attributes.find((attr: any) => String(attr?.id ?? "").toUpperCase() === "BRAND");
  const candidateBrand = normalizeText(brandAttribute?.value_name ?? brandAttribute?.value ?? "");
  if (!candidateBrand) return 0;
  if (candidateBrand.includes(normalizedReferenceBrand) || normalizedReferenceBrand.includes(candidateBrand)) {
    return 0.3;
  }
  return -0.5;
}

function chooseCategory(response: MlPricingResponse, preferredId?: string) {
  const categories = response.categoryDiscovery || [];
  return categories.find((item) => item.category_id === preferredId) || categories[0];
}

function firstProduct(response: MlPricingResponse) {
  return response.productByGtin?.results?.[0] || response.productByName?.results?.[0];
}

function firstCompetitorCategoryId(competitors: PricingCompetitorInput[]) {
  return competitors.find((item) => item.categoryId)?.categoryId;
}

function firstPictureUrl(product: any) {
  return stringValue(product?.pictures?.[0]?.url || product?.pictures?.[0]?.secure_url);
}

function mapCompetitor(
  item: any,
  fallbackTitle?: string,
  fallbackImageUrl?: string,
  referenceTitle?: string,
  matchSuspectReason?: string
): PricingCompetitorInput {
  const title = stringValue(item.title) || fallbackTitle;
  const suspectReason = matchSuspectReason || detectSuspectCompetitor(title, referenceTitle);
  return {
    mlItemId: stringValue(item.item_id ?? item.id),
    sellerId: stringValue(item.seller_id ?? item.seller?.id),
    title,
    price: numberOrNull(item.price),
    permalink: stringValue(item.permalink),
    imageUrl: stringValue(item.thumbnail ?? item.secure_thumbnail) || fallbackImageUrl,
    categoryId: stringValue(item.category_id),
    freeShipping: Boolean(item.shipping?.free_shipping),
    listingTypeId: stringValue(item.listing_type_id),
    isValidForPricing: !suspectReason,
    reviewStatus: suspectReason ? "suspect" : "pending",
    suspectReason,
    rawData: toJsonString(item) || undefined
  };
}

function detectSuspectCompetitor(title?: string, referenceTitle?: string) {
  const text = normalizeText(title);
  if (!text) return undefined;
  if (hasMultipackPattern(referenceTitle)) return undefined;
  return hasMultipackPattern(text) ? "Possivel kit, lote ou multipack" : undefined;
}

function hasMultipackPattern(value?: string) {
  const text = normalizeText(value);
  if (!text) return false;
  const patterns = [
    /\bkit\b/,
    /\bjogo\b/,
    /\bpar\b/,
    /\bcaixa\b/,
    /\bpacote\b/,
    /\blote\b/,
    /\b\d+\s*(un|und|unid|unidade|unidades|pcs|pecas|peças)\b/,
    /\b\d+\s*x\b/,
    /\bx\s*\d+\b/
  ];
  return patterns.some((pattern) => pattern.test(text));
}

function isComparableTitle(reference?: string, candidate?: string) {
  const referenceTokens = searchableTokens(reference);
  const candidateTokens = searchableTokens(candidate);
  if (!referenceTokens.length || !candidateTokens.length) return false;

  const candidateSet = new Set(candidateTokens);
  const matches = referenceTokens.filter((token) => tokenMatches(token, candidateSet));
  const requiredMatches = referenceTokens.length <= 2 ? referenceTokens.length : Math.max(2, Math.ceil(referenceTokens.length * 0.45));

  const anchors = referenceTokens.filter((token) => isAnchorToken(token));
  const hasAnchorMatch = !anchors.length || anchors.some((token) => tokenMatches(token, candidateSet));
  const hasRequiredSpecificMatches = requiredSpecificTokensMatch(referenceTokens, candidateSet);

  return hasAnchorMatch && hasRequiredSpecificMatches && matches.length >= requiredMatches;
}

function titleMatchScore(reference?: string, candidate?: string) {
  const referenceTokens = searchableTokens(reference);
  const candidateTokens = searchableTokens(candidate);
  if (!referenceTokens.length || !candidateTokens.length) return 0;

  const candidateSet = new Set(candidateTokens);
  const matches = referenceTokens.filter((token) => tokenMatches(token, candidateSet));
  const anchorTokens = referenceTokens.filter((token) => isAnchorToken(token));
  const anchorMatches = anchorTokens.filter((token) => tokenMatches(token, candidateSet));
  const tokenScore = matches.length / referenceTokens.length;
  const anchorScore = anchorTokens.length ? anchorMatches.length / anchorTokens.length : 1;
  const specificPenalty = requiredSpecificTokensMatch(referenceTokens, candidateSet) ? 0 : 0.4;

  return Math.max(0, tokenScore * 0.75 + anchorScore * 0.25 - specificPenalty);
}

const SEARCH_STOPWORDS = new Set([
  "a",
  "as",
  "c",
  "com",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "na",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "p",
  "para",
  "por",
  "sem"
]);

const GENERIC_PRODUCT_TOKENS = new Set([
  "acabamento",
  "parede",
  "produto",
  "unidade",
  "unidades",
  "unitario",
  "peca",
  "pecas",
  "kit",
  "novo",
  "manual"
]);

function searchableTokens(value?: string) {
  const text = normalizeText(value)
    .replace(/[\u00b5\u03bc]/g, "u")
    .replace(/(\d+),(\d+)/g, "$1.$2");

  return Array.from(new Set(text.match(/[a-z0-9]+(?:\.[0-9]+)?[a-z]*/g) || []))
    .filter((token) => token.length > 1)
    .filter((token) => !SEARCH_STOPWORDS.has(token));
}

function isAnchorToken(token: string) {
  if (GENERIC_PRODUCT_TOKENS.has(token)) return false;
  if (/^\d+$/.test(token)) return false;
  return token.length >= 4 || /\d/.test(token);
}

function requiredSpecificTokensMatch(referenceTokens: string[], candidateSet: Set<string>) {
  const numericTokens = referenceTokens.filter((token) => /\d/.test(token));
  if (numericTokens.length && !numericTokens.some((token) => tokenMatches(token, candidateSet))) {
    return false;
  }

  const unitTokens = referenceTokens.filter((token) => ["mm", "cm", "m", "kg", "g", "w", "v", "uf"].includes(token));
  if (unitTokens.length && !unitTokens.some((token) => tokenMatches(token, candidateSet))) {
    return false;
  }

  return true;
}

function tokenMatches(referenceToken: string, candidateSet: Set<string>) {
  if (candidateSet.has(referenceToken)) return true;
  if (referenceToken === "split" && candidateSet.has("condicionado")) return true;
  if (referenceToken === "condicionado" && candidateSet.has("split")) return true;
  return false;
}

function classifyCompetitiveness(differencePercent: number | null, competitorCount: number) {
  if (!competitorCount) return "Sem concorrente confiavel";
  if (differencePercent === null) return "Sem preco atual";
  if (differencePercent > 5) return "Acima do mercado";
  if (differencePercent < -5) return "Abaixo do mercado";
  return "Dentro da media";
}

function errorResult(row: PricingInputRow, message: string): PricingCalculationResult {
  return {
    productName: stringValue(row["Nome do Produto"] ?? row.Produto ?? row.Nome) || "Produto sem nome",
    cost: null,
    currentPrice: null,
    suggestedPrice: null,
    competitorAverage: null,
    competitorMin: null,
    competitorMax: null,
    competitorCount: 0,
    marketplaceFeePercent: null,
    marketplaceFeeAmount: null,
    fixedFeeAmount: null,
    shippingCostAmount: null,
    buyerFreeShipping: false,
    taxPercent: null,
    extraFixedFee: null,
    extraPercent: null,
    desiredMarginPercent: null,
    differenceAmount: null,
    differencePercent: null,
    competitivenessStatus: "Erro",
    listingTypeId: "gold_special",
    rawInput: toJsonString(row) || "{}",
    rawMarketplaceFee: null,
    competitors: [],
    error: message,
    status: "error"
  };
}

function average(values: number[]) {
  return values.length ? roundMoney(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function parsePercent(value: unknown) {
  const parsed = parseBrazilianNumber(value);
  if (parsed === null) return 0;
  return parsed >= 1 ? parsed : parsed * 100;
}

function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : parseBrazilianNumber(value);
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text || undefined;
}

function normalizeText(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}
