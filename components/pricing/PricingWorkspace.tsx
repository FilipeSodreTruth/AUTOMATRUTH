import type {
  MarketplaceApproval,
  MlApprovalCandidate,
  PricingDecisionResult
} from "@/components/PricingDecisionTable";
import type { PricingCompetitorSetData } from "@/components/PricingCompetitorSetPanel";
import type { MlPricingCategoryStatus } from "@/lib/ml-pricing-category";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";

export type PricingWorkspaceFilter =
  | "all"
  | "pending"
  | "alerts"
  | "ready"
  | "approved";

export type PricingWorkspaceResult = PricingDecisionResult & {
  priceRequest?: import("@/lib/pricing-cards").CardPriceRequest;
  categoryStatus: MlPricingCategoryStatus;
  categoryPath: string | null;
  categorySuggestions: string | null;
  categoryConfirmedAt: string | Date | null;
  categoryRevision: number;
  variationCount: number;
};

export function approvalsFromResults(
  results: PricingWorkspaceResult[]
): Record<string, MarketplaceApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

export function recommendedApprovalCandidate(
  result: PricingWorkspaceResult
): MlApprovalCandidate | null {
  const buyerShippingStatus = result.buyerFreeShipping
    ? "free"
    : "paid_by_buyer";
  const scenario = result.scenarios?.find((item) =>
    item.id &&
    item.listingTypeId === result.listingTypeId &&
    item.buyerShippingStatus === buyerShippingStatus &&
    item.suggestedPrice === result.suggestedPrice &&
    item.quoteConfidence !== "unavailable"
  );
  if (!scenario?.id || scenario.suggestedPrice == null) return null;
  return {
    status: "ready",
    source: "recommended",
    approvedPriceCents: Math.round(scenario.suggestedPrice * 100),
    pricingListingScenarioId: scenario.id
  };
}

export function sameApprovalCandidate(
  left: MlApprovalCandidate | undefined,
  right: MlApprovalCandidate
) {
  if (!left || left.status !== right.status) return false;
  if (left.status !== "ready" || right.status !== "ready") return true;
  return left.source === right.source &&
    left.approvedPriceCents === right.approvedPriceCents &&
    left.pricingListingScenarioId === right.pricingListingScenarioId;
}

export function hasWorkspaceAlert(result: PricingWorkspaceResult) {
  if (!isConfirmedMlPricingCategory(result.categoryStatus)) return false;
  return result.status !== "ok" || result.suggestedPrice == null;
}

export function isWorkspacePending(result: PricingWorkspaceResult) {
  return !isConfirmedMlPricingCategory(result.categoryStatus);
}

export function isWorkspaceReady(result: PricingWorkspaceResult) {
  return isConfirmedMlPricingCategory(result.categoryStatus) &&
    result.status === "ok" &&
    result.suggestedPrice != null;
}

export function workspaceResultStatus(result: PricingWorkspaceResult) {
  if (isWorkspacePending(result)) {
    return { label: "Pendente · confirmar categoria", color: "var(--warn)" };
  }
  if (isWorkspaceReady(result)) {
    return { label: "Pronto", color: "var(--ok)" };
  }
  return { label: "Alerta · erro na precificação", color: "var(--danger)" };
}

export function filterWorkspaceResults(
  results: PricingWorkspaceResult[],
  filter: PricingWorkspaceFilter,
  query: string,
  approvals?: Record<string, MarketplaceApproval>
): PricingWorkspaceResult[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return results
    .filter((result) => {
      if (filter === "pending") return isWorkspacePending(result);
      if (filter === "ready") return isWorkspaceReady(result);
      if (filter === "approved") return approvals?.[result.id]?.status === "approved";
      if (filter === "alerts") return hasWorkspaceAlert(result);
      return true;
    })
    .filter((result) =>
      !normalizedQuery ||
      `${result.productName} ${result.sku || ""}`
        .toLocaleLowerCase()
        .includes(normalizedQuery)
    );
}

export function approvalSituation({
  approval,
  approvalEligible,
  selected,
  linked
}: {
  approval: MarketplaceApproval | undefined;
  approvalEligible: boolean;
  selected: boolean;
  linked: boolean;
}) {
  if (approval?.status === "stale") {
    return { label: "Aprovação desatualizada", color: "var(--danger)" };
  }
  if (!approval || approval.status !== "approved") {
    return approvalEligible
      ? { label: "Aguardando aprovação", color: "var(--muted)" }
      : { label: "Confirme a categoria para aprovar", color: "var(--warn)" };
  }
  if (!linked) {
    return { label: "Não vinculado no Bling", color: "var(--warn)" };
  }
  if (selected) {
    return { label: "Pronto para enviar", color: "var(--ok)" };
  }
  return { label: "Aprovado", color: "var(--ok)" };
}

export function marginPercentValue(profit: number | null, price: number | null) {
  if (profit == null || price == null || price <= 0) return null;
  return (profit / price) * 100;
}

export function formatPercentValue(value: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 100);
}

export function profitColor(profit: number | null) {
  return profit != null && profit <= 0 ? "var(--danger)" : "var(--ok)";
}

export function emptyCompetitorSet(
  result: PricingWorkspaceResult
): PricingCompetitorSetData {
  return {
    rootProductId: result.productReviewId ?? result.id,
    rootProductName: result.productName,
    status: "needs_review",
    lastRefreshedAt: null,
    version: null,
    hasSuccessfulRefresh: false,
    activeCount: 0,
    capturedAverage: null,
    selections: []
  };
}
