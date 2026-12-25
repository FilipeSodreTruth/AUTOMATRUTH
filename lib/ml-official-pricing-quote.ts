import { meliFetch } from "@/lib/meli-client";
import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";
import {
  ML_NEUTRAL_SELLER_CONTEXT,
  ML_STANDARD_LOGISTICS,
  toMlApiReputation,
  type UiSellerReputation
} from "@/lib/ml-pricing-context";

type ListingTypeId = "gold_special" | "gold_pro";

function describeMlErrorBody(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof record.message === "string" && record.message.trim()) {
    parts.push(record.message.trim());
  }
  if (typeof record.error === "string" && record.error.trim()) {
    parts.push(record.error.trim());
  }
  if (Array.isArray(record.cause)) {
    for (const entry of record.cause) {
      if (entry && typeof entry === "object") {
        const description = (entry as Record<string, unknown>).description;
        const code = (entry as Record<string, unknown>).code;
        if (typeof description === "string" && description.trim()) {
          parts.push(
            typeof code === "string" && code.trim()
              ? `${code.trim()}: ${description.trim()}`
              : description.trim()
          );
        }
      }
    }
  }
  return parts.length > 0 ? parts.join(" | ") : null;
}

export type OfficialMlScenarioQuote = {
  listingTypeId: ListingTypeId;
  buyerFreeShipping: boolean;
  mandatoryFreeShipping: boolean;
  explicitMandatoryFreeShipping?: boolean;
  freeShippingByMeli?: boolean;
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  quoteSource: "official_api" | "official_api_cache";
  quotedAt: string;
  missingContext: string | null;
  quoteMetadata: string;
};

export type OfficialMlScenarioQuoteInput = {
  categoryId: string;
  price: number;
  listingTypeId: ListingTypeId;
  buyerFreeShipping: boolean;
  dimensions: MlPackageDimensions;
  sellerReputation: UiSellerReputation;
  condition?: string;
  // Identificador da conta autenticada, fornecido pelo servidor na pré-venda.
  referenceUserId?: string;
  // Cotacao de frete reaproveitada de uma rodada anterior (dimensoes iguais,
  // <24h) - pula a chamada shipping_options/free e so recota a taxa.
  pinnedShipping?: ShippingQuote | null;
};

type CacheEntry<T> = { expiresAt: number; value: T };
type FeeQuote = {
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
};
type ShippingQuote = {
  shippingCostAmount: number | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  mandatoryFreeShipping: boolean;
  explicitMandatoryFreeShipping?: boolean;
  freeShippingByMeli?: boolean;
};

const feeCache = new Map<string, CacheEntry<FeeQuote>>();
const shippingCache = new Map<string, CacheEntry<ShippingQuote>>();
const ttlMs = () => {
  const configured = Number(process.env.ML_PRICING_QUOTE_TTL_MS || 300000);
  return Number.isFinite(configured) && configured > 0 ? configured : 300000;
};

function technicalUserId() {
  const value = process.env.ML_QUOTE_USER_ID?.trim();
  if (!value) throw new Error("ML_QUOTE_USER_ID nao configurado.");
  return value;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function positiveNumber(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : null;
}

function cacheValue<T>(cache: Map<string, CacheEntry<T>>, key: string) {
  const cached = cache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return cached.value;
}

function setCacheValue<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T) {
  cache.set(key, { expiresAt: Date.now() + ttlMs(), value });
}

export function clearOfficialMlQuoteCache() {
  feeCache.clear();
  shippingCache.clear();
}

export async function quoteOfficialMlScenario(
  input: OfficialMlScenarioQuoteInput
): Promise<OfficialMlScenarioQuote> {
  const userId = input.referenceUserId || technicalUserId();
  const condition = input.condition || "new";
  const dimensions = `${input.dimensions.heightCm}x${input.dimensions.widthCm}x${input.dimensions.lengthCm},${input.dimensions.weightG}`;
  const shippingPath = `/users/${userId}/shipping_options/free`;
  const shippingQuery = {
    dimensions,
    item_price: input.price,
    category_id: input.categoryId,
    listing_type_id: input.listingTypeId,
    mode: ML_STANDARD_LOGISTICS.mode,
    logistic_type: ML_STANDARD_LOGISTICS.logisticType,
    verbose: true,
    free_shipping: input.buyerFreeShipping,
    reputation: toMlApiReputation(input.sellerReputation),
    seller_status: ML_NEUTRAL_SELLER_CONTEXT.sellerStatus,
    seller_type: ML_NEUTRAL_SELLER_CONTEXT.sellerType,
    condition
  };
  const shippingKey = JSON.stringify([userId, shippingQuery]);
  let shippingQuote = input.pinnedShipping ?? cacheValue(shippingCache, shippingKey);
  const shippingFromCache = shippingQuote !== null;
  let shippingReadyForFee = shippingFromCache;
  const missingContext: string[] = [];

  if (!shippingQuote) {
    try {
      const response = await meliFetch(shippingPath, { query: shippingQuery });
      if (response.ok) {
        const coverage = response.body?.coverage?.all_country;
        if (coverage) {
          const discount = coverage.discount || {};
          const explicitMandatoryFreeShipping =
            coverage.mandatory_free_shipping === true ||
            response.body?.mandatory_free_shipping === true;
          const promotedAmount = finiteNumber(discount.promoted_amount);
          const listCost = finiteNumber(coverage.list_cost);
          shippingQuote = {
            shippingCostAmount: listCost,
            billableWeightG: positiveNumber(coverage.billable_weight),
            shippingDiscountRate: finiteNumber(discount.rate),
            shippingDiscountType:
              typeof discount.type === "string" ? discount.type : null,
            shippingPromotedAmount: promotedAmount,
            freeShippingByMeli: coverage.free_shipping_by_meli === true,
            explicitMandatoryFreeShipping,
            mandatoryFreeShipping: explicitMandatoryFreeShipping || discount.type === "mandatory"
          };
          if (shippingQuote.billableWeightG === null) {
            missingContext.push(`${shippingPath}: billable_weight ausente ou invalido`);
          }
          if (listCost === null) {
            missingContext.push(`${shippingPath}: list_cost ausente ou invalido`);
          }
          shippingReadyForFee =
            shippingQuote.billableWeightG !== null &&
            listCost !== null &&
            shippingQuote.shippingCostAmount !== null;
          if (shippingReadyForFee) {
            setCacheValue(shippingCache, shippingKey, shippingQuote);
          }
        } else {
          missingContext.push(`${shippingPath}: cobertura ausente`);
        }
      } else {
        const reason = describeMlErrorBody(response.body);
        missingContext.push(
          reason
            ? `${shippingPath}: HTTP ${response.status} (${reason})`
            : `${shippingPath}: HTTP ${response.status}`
        );
      }
    } catch {
      missingContext.push(`${shippingPath}: indisponivel`);
    }
  }

  const billableWeightG = shippingQuote?.billableWeightG ?? null;
  let feeQuote: FeeQuote | null = null;
  let feeFromCache = false;

  if (shippingReadyForFee && billableWeightG !== null) {
    const feePath = "/sites/MLB/listing_prices";
    const feeQuery = {
      category_id: input.categoryId,
      price: input.price,
      listing_type_id: input.listingTypeId,
      billable_weight: billableWeightG,
      logistic_type: ML_STANDARD_LOGISTICS.logisticType,
      shipping_mode: ML_STANDARD_LOGISTICS.mode
    };
    const feeKey = JSON.stringify(feeQuery);
    feeQuote = cacheValue(feeCache, feeKey);
    feeFromCache = feeQuote !== null;

    if (!feeQuote) {
      try {
        const response = await meliFetch(feePath, { query: feeQuery });
        if (response.ok) {
          const rows = Array.isArray(response.body)
            ? response.body
            : response.body && typeof response.body === "object"
              ? [response.body]
              : [];
          const row = rows.find(
            (candidate) => candidate?.listing_type_id === input.listingTypeId
          );
          if (row) {
            feeQuote = {
              saleFeeAmount: finiteNumber(row.sale_fee_amount),
              percentageFee: finiteNumber(row.sale_fee_details?.percentage_fee),
              fixedFeeAmount: finiteNumber(row.sale_fee_details?.fixed_fee)
            };
            if (feeQuote.saleFeeAmount === null) {
              missingContext.push(
                `${feePath}: sale_fee_amount ausente ou invalido`
              );
            } else {
              setCacheValue(feeCache, feeKey, feeQuote);
            }
          } else {
            missingContext.push(`${feePath}: cotacao ausente`);
          }
        } else {
          const reason = describeMlErrorBody(response.body);
          missingContext.push(
            reason
              ? `${feePath}: HTTP ${response.status} (${reason})`
              : `${feePath}: HTTP ${response.status}`
          );
        }
      } catch {
        missingContext.push(`${feePath}: indisponivel`);
      }
    }
  }

  const safeShippingQuote: ShippingQuote = shippingQuote ?? {
    shippingCostAmount: null,
    billableWeightG: null,
    shippingDiscountRate: null,
    shippingDiscountType: null,
    shippingPromotedAmount: null,
    mandatoryFreeShipping: false
  };
  const safeFeeQuote: FeeQuote = feeQuote ?? {
    saleFeeAmount: null,
    percentageFee: null,
    fixedFeeAmount: null
  };
  const quoteSource =
    shippingFromCache && feeFromCache
      ? ("official_api_cache" as const)
      : ("official_api" as const);
  const quoteMetadata = JSON.stringify({
    request: {
      categoryId: input.categoryId,
      price: input.price,
      listingTypeId: input.listingTypeId,
      buyerFreeShipping: input.buyerFreeShipping,
      dimensions: input.dimensions,
      sellerReputation: input.sellerReputation,
      condition,
      logistics: ML_STANDARD_LOGISTICS,
      sellerContext: ML_NEUTRAL_SELLER_CONTEXT
    },
    quote: {
      ...safeFeeQuote,
      ...safeShippingQuote
    }
  });

  return {
    listingTypeId: input.listingTypeId,
    buyerFreeShipping: input.buyerFreeShipping,
    ...safeShippingQuote,
    ...safeFeeQuote,
    quoteSource,
    quotedAt: new Date().toISOString(),
    missingContext: missingContext.length > 0 ? missingContext.join("; ") : null,
    quoteMetadata
  };
}
