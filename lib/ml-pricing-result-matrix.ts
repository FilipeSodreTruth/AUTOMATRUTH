import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";
import {
  ML_STANDARD_LOGISTICS,
  type UiSellerReputation
} from "@/lib/ml-pricing-context";
import {
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  evaluateMlPriceScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
import { pinnedShippingKey, type CachedShippingQuote } from "@/lib/ml-shipping-quote-cache";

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
  selectedBuyerFreeShipping: boolean;
  // Cotacoes de frete das ultimas 24h com as mesmas dimensoes (uma por
  // combinacao tipo de anuncio x frete) - pula shipping_options/free pra
  // quem ja tem cotacao valida, ver lib/ml-shipping-quote-cache.ts.
  recentShippingQuotes?: Map<string, CachedShippingQuote>;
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

function selectPreferredScenario(
  scenarios: CalculatedMlPricingScenario[],
  selectedListingTypeId: "gold_special" | "gold_pro",
  selectedBuyerFreeShipping: boolean
): CalculatedMlPricingScenario | null {
  // O ML pode exigir frete gratis mesmo quando o usuario preferiu "pago pelo
  // comprador" (preco/categoria empurram pra cima do limiar). Nesse caso o
  // cenario "pago" fica indisponivel (evaluateQuote rejeita), entao caimos
  // pro cenario gratis do mesmo tipo de anuncio.
  const preferred = scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      scenario.buyerFreeShipping === selectedBuyerFreeShipping
  );
  const effectiveFreeShipping =
    selectedBuyerFreeShipping || Boolean(preferred?.mandatoryFreeShipping);
  return scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      scenario.buyerFreeShipping === effectiveFreeShipping
  ) ?? null;
}

export async function quoteMlPricingMatrix(
  input: MlPricingMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const {
    selectedListingTypeId,
    selectedBuyerFreeShipping,
    recentShippingQuotes,
    ...scenarioInput
  } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      calculateMlPricingScenario({
        ...scenarioInput,
        ...combination,
        pinnedShipping: recentShippingQuotes?.get(
          pinnedShippingKey(combination.listingTypeId, combination.buyerFreeShipping)
        )
      })
    )
  );
  return {
    scenarios,
    selected: selectPreferredScenario(scenarios, selectedListingTypeId, selectedBuyerFreeShipping)
  };
}

export type MlReceivablePricingMatrixInput = {
  categoryId: string;
  initialPrice: number;
  cost: number;
  desiredNetReceivable: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
  selectedBuyerFreeShipping: boolean;
  recentShippingQuotes?: Map<string, CachedShippingQuote>;
};

export async function receivableMlPricingMatrix(
  input: MlReceivablePricingMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const {
    selectedListingTypeId,
    selectedBuyerFreeShipping,
    recentShippingQuotes,
    ...scenarioInput
  } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      calculateMlPricingScenarioForReceivable({
        ...scenarioInput,
        ...combination,
        pinnedShipping: recentShippingQuotes?.get(
          pinnedShippingKey(combination.listingTypeId, combination.buyerFreeShipping)
        )
      })
    )
  );
  return {
    scenarios,
    selected: selectPreferredScenario(scenarios, selectedListingTypeId, selectedBuyerFreeShipping)
  };
}

export type MlPricingEvaluationMatrixInput = {
  categoryId: string;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
  selectedBuyerFreeShipping: boolean;
  recentShippingQuotes?: Map<string, CachedShippingQuote>;
};

export async function evaluateMlPricingMatrix(
  input: MlPricingEvaluationMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const {
    selectedListingTypeId,
    selectedBuyerFreeShipping,
    recentShippingQuotes,
    price,
    ...scenarioInput
  } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      evaluateMlPriceScenario({
        ...scenarioInput,
        price,
        ...combination,
        pinnedShipping: recentShippingQuotes?.get(
          pinnedShippingKey(combination.listingTypeId, combination.buyerFreeShipping)
        )
      })
    )
  );
  return {
    scenarios,
    selected: selectPreferredScenario(scenarios, selectedListingTypeId, selectedBuyerFreeShipping)
  };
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
