import type { PricingCompetitorProductSummary } from "@/components/PricingCompetitorSetQueue";
import { summarizeCompetitorEligibility } from "@/lib/pricing-competitor-set";

export type CompetitorQueueProduct = {
  id: string;
  originalName: string;
  sku: string | null;
  competitorSetAsRoot: {
    status: string;
    refreshFlowId: string | null;
    refreshExpectedCount: number;
    refreshCompletedCount: number;
    lastRefreshedAt: Date | null;
    updatedAt: Date;
    selections: Array<{
      id: string;
      mlItemId: string;
      sellerId: string | null;
      catalogProductId: string | null;
      title: string | null;
      permalink: string | null;
      imageUrl: string | null;
      isActive: boolean;
      lastCapturedPrice: number | null;
      lastCapturedAt: Date | null;
      lastCaptureStatus: string;
      refreshFlowId: string | null;
      lastRefreshFlowId: string | null;
      updatedAt: Date;
    }>;
  } | null;
};

export function toCompetitorSummary(product: CompetitorQueueProduct): PricingCompetitorProductSummary {
  const competitorSet = product.competitorSetAsRoot;
  const selections = competitorSet?.selections || [];
  const activeSelections = selections.filter((selection) => selection.isActive);
  const eligibility = summarizeCompetitorEligibility(competitorSet, selections);
  const productName = product.originalName.trim() || product.sku?.trim() || "Produto";

  return {
    productId: product.id,
    productName,
    hasSuccessfulRefresh: eligibility.hasSuccessfulRefresh,
    competitorSet: {
      rootProductId: product.id,
      rootProductName: productName,
      status: competitorSet?.status || "needs_review",
      lastRefreshedAt: competitorSet?.lastRefreshedAt?.toISOString() || null,
      version: competitorSet ? latestCompetitorVersion(competitorSet) : null,
      hasSuccessfulRefresh: eligibility.hasSuccessfulRefresh,
      activeCount: activeSelections.length,
      capturedAverage: eligibility.capturedAverage,
      selections: selections.map((selection) => ({
        ...selection,
        lastCapturedAt: selection.lastCapturedAt?.toISOString() || null
      }))
    }
  };
}

function latestCompetitorVersion(
  competitorSet: NonNullable<CompetitorQueueProduct["competitorSetAsRoot"]>
) {
  return new Date(Math.max(
    competitorSet.updatedAt.getTime(),
    ...competitorSet.selections.map((selection) => selection.updatedAt.getTime())
  )).toISOString();
}
