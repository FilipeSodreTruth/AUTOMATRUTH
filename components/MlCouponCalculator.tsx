"use client";

import type { PricingDecisionResult } from "@/components/PricingDecisionTable";
import type { PromotionQuote, PromotionTarget } from "@/lib/marketplace-promotion";
import { PromotionCalculator } from "@/components/pricing/PromotionCalculator";

type MlQuote = PromotionQuote & { listingTypeId: string; missingContext?: string | null };

export function MlCouponCalculator({
  result, simulatedPrice, quick = false
}: {
  result: PricingDecisionResult;
  simulatedPrice?: number | null;
  quick?: boolean;
}) {
  async function calculate(target: PromotionTarget, signal: AbortSignal) {
    const response = await fetch(`/api/pricing/results/${result.id}/${target.kind === "margin" ? "coupon" : "simulate"}`, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(target.kind === "margin" ? { desiredMarginPercent: target.bps / 100, listingTypeId: result.listingTypeId } : { price: target.cents / 100 }),
        buyerFreeShipping: result.buyerFreeShipping
      })
    });
    const data = await response.json();
    const scenario: MlQuote | undefined = target.kind === "margin" ? data?.scenario :
      data?.scenarios?.find((s: MlQuote) => s.listingTypeId === result.listingTypeId);
    if (!response.ok || !data?.ok || scenario?.suggestedPrice == null ||
        (target.kind === "price" && Math.round(scenario.suggestedPrice * 100) !== target.cents)) {
      throw new Error(data?.error || scenario?.missingContext || "Não foi possível cotar o preço final.");
    }
    return scenario;
  }

  return <PromotionCalculator quick={quick} calculate={calculate}
    context={JSON.stringify([result.id, result.cost, result.listingTypeId, result.buyerFreeShipping])}
    price={simulatedPrice ?? result.suggestedPrice} recommended={result.suggestedPrice}
    desiredMarginPercent={result.desiredMarginPercent} />;
}
