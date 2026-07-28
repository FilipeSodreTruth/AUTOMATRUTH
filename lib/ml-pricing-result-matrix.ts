import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";
import {
  ML_STANDARD_LOGISTICS,
  type UiSellerReputation
} from "@/lib/ml-pricing-context";
import {
  calculateMlPricingScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";

export type MlPricingMatrixInput = {
  categoryId: string;
  initialPrice: number;
  cost: number;
  desiredMarginPercent: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
};

export type MlPricingScenarioPersistence = {
  listingTypeId: "gold_special" | "gold_pro";
  suggestedPrice: number | null;
  marketplaceFeePercent: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxAmount: number | null;
  extraFeeAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
  logisticType: typeof ML_STANDARD_LOGISTICS.logisticType;
  shippingMode: typeof ML_STANDARD_LOGISTICS.mode;
  buyerShippingStatus: "paid_by_buyer" | "free";
  sellerReputation: UiSellerReputation;
  mandatoryFreeShipping: boolean;
  quoteSource: string;
  quotedAt: Date;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  quoteMetadata: string;
  quoteConfidence: "official" | "unavailable";
  missingContext: string | null;
};

const COMBINATIONS = [
  { listingTypeId: "gold_special", buyerFreeShipping: false },
  { listingTypeId: "gold_special", buyerFreeShipping: true },
  { listingTypeId: "gold_pro", buyerFreeShipping: false },
  { listingTypeId: "gold_pro", buyerFreeShipping: true }
] as const;

export async function quoteMlPricingMatrix(
  input: MlPricingMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const { selectedListingTypeId, ...scenarioInput } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      calculateMlPricingScenario({ ...scenarioInput, ...combination })
    )
  );
  const paid = scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      !scenario.buyerFreeShipping
  );
  const selected = scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      scenario.buyerFreeShipping === Boolean(paid?.mandatoryFreeShipping)
  ) ?? null;

  return { scenarios, selected };
}

export function toMlPricingScenarioPersistence(
  scenario: CalculatedMlPricingScenario,
  sellerReputation: UiSellerReputation
): MlPricingScenarioPersistence[] {
  if (!scenario.buyerFreeShipping && scenario.mandatoryFreeShipping) {
    return [];
  }

  return [{
    listingTypeId: scenario.listingTypeId,
    suggestedPrice: scenario.suggestedPrice,
    marketplaceFeePercent: scenario.percentageFee,
    marketplaceFeeAmount: scenario.saleFeeAmount,
    fixedFeeAmount: scenario.fixedFeeAmount,
    shippingCostAmount: scenario.shippingCostAmount,
    taxAmount: scenario.taxAmount,
    extraFeeAmount: scenario.extraFeeAmount,
    netReceivable: scenario.netReceivable,
    netProfit: scenario.netProfit,
    netMarginPercent: scenario.netMarginPercent,
    logisticType: ML_STANDARD_LOGISTICS.logisticType,
    shippingMode: ML_STANDARD_LOGISTICS.mode,
    buyerShippingStatus: scenario.buyerFreeShipping ? "free" : "paid_by_buyer",
    sellerReputation,
    mandatoryFreeShipping: scenario.mandatoryFreeShipping,
    quoteSource: scenario.quoteSource,
    quotedAt: new Date(scenario.quotedAt),
    billableWeightG: scenario.billableWeightG,
    shippingDiscountRate: scenario.shippingDiscountRate,
    shippingDiscountType: scenario.shippingDiscountType,
    shippingPromotedAmount: scenario.shippingPromotedAmount,
    quoteMetadata: scenario.quoteMetadata,
    quoteConfidence: scenario.quoteConfidence,
    missingContext: scenario.missingContext
  }];
}
