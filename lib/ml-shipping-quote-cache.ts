import { prisma } from "@/lib/prisma";
import { fromJsonString } from "@/lib/json";
import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";

export type CachedShippingQuote = {
  quotedPrice: number;
  shippingCostAmount: number | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  mandatoryFreeShipping: boolean;
};

const CACHE_WINDOW_MS = 24 * 60 * 60 * 1000;

function combinationKey(listingTypeId: string, buyerShippingStatus: string) {
  return `${listingTypeId}:${buyerShippingStatus}`;
}

function dimensionsMatch(
  current: MlPackageDimensions,
  cached: MlPackageDimensions | null
) {
  return (
    !!cached &&
    current.heightCm === cached.heightCm &&
    current.widthCm === cached.widthCm &&
    current.lengthCm === cached.lengthCm &&
    current.weightG === cached.weightG
  );
}

// Cotacao de frete oficial (shipping_options/free) e lenta. Ela pode ser
// reaproveitada por ate 24h quando as dimensoes batem, mas somente no mesmo
// preco: a obrigatoriedade e o custo do frete tambem podem mudar por faixa.
export async function findRecentShippingQuotes(
  productReviewId: string,
  dimensions: MlPackageDimensions
): Promise<Map<string, CachedShippingQuote>> {
  const scenarios = await prisma.pricingListingScenario.findMany({
    where: {
      pricingProductResult: { productReviewId },
      quoteConfidence: "official",
      quotedAt: { gte: new Date(Date.now() - CACHE_WINDOW_MS) }
    },
    orderBy: { quotedAt: "desc" },
    select: {
      listingTypeId: true,
      buyerShippingStatus: true,
      shippingCostAmount: true,
      billableWeightG: true,
      shippingDiscountRate: true,
      shippingDiscountType: true,
      shippingPromotedAmount: true,
      mandatoryFreeShipping: true,
      quoteMetadata: true
    }
  });

  const found = new Map<string, CachedShippingQuote>();
  for (const scenario of scenarios) {
    const key = combinationKey(scenario.listingTypeId, scenario.buyerShippingStatus);
    // Mais recente primeiro - a primeira ocorrencia de cada combinacao ja e a
    // que vale, as seguintes (mais antigas) sao ignoradas.
    if (found.has(key)) continue;
    if (scenario.shippingCostAmount == null || scenario.billableWeightG == null) continue;

    const metadata = fromJsonString<{ request?: { dimensions?: unknown; price?: unknown } }>(
      scenario.quoteMetadata,
      {}
    );
    const cachedDimensions =
      (metadata?.request?.dimensions as MlPackageDimensions | undefined) ?? null;
    if (!dimensionsMatch(dimensions, cachedDimensions)) continue;
    const quotedPrice = Number(metadata?.request?.price);
    if (!Number.isFinite(quotedPrice) || quotedPrice <= 0) continue;

    found.set(key, {
      quotedPrice,
      shippingCostAmount: scenario.shippingCostAmount,
      billableWeightG: scenario.billableWeightG,
      shippingDiscountRate: scenario.shippingDiscountRate,
      shippingDiscountType: scenario.shippingDiscountType,
      shippingPromotedAmount: scenario.shippingPromotedAmount,
      mandatoryFreeShipping: scenario.mandatoryFreeShipping
    });
  }
  return found;
}

export function pinnedShippingKey(listingTypeId: string, buyerFreeShipping: boolean) {
  return combinationKey(listingTypeId, buyerFreeShipping ? "free" : "paid_by_buyer");
}
