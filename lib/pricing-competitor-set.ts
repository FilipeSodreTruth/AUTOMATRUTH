import type { ProductReview } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type ProductIdentity = Pick<ProductReview, "id" | "projectId" | "sku" | "gtin" | "brand" | "originalName" | "parentSku" | "relationType">;

export type CuratedCompetitorSelection = {
  id: string;
  mlItemId: string;
  sellerId?: string | null;
  catalogProductId?: string | null;
  title?: string | null;
  permalink?: string | null;
  imageUrl?: string | null;
  lastCapturedPrice?: number | null;
  lastCapturedAt?: Date | null;
  lastCaptureStatus?: string | null;
  lastRefreshFlowId?: string | null;
};

export type CompetitorEligibilitySet = {
  status: string;
  refreshFlowId?: string | null;
};

export type CompetitorEligibilitySelection = {
  isActive: boolean;
  lastCapturedPrice?: number | null;
  lastCaptureStatus?: string | null;
  lastRefreshFlowId?: string | null;
};

export async function resolvePricingRoot(product: ProductIdentity): Promise<ProductIdentity> {
  if (product.relationType !== "variation") return product;
  if (!hasNonBlankText(product.projectId) || !hasNonBlankText(product.parentSku)) {
    throw new Error("Produto pai da variacao nao encontrado.");
  }

  const parent = await prisma.productReview.findFirst({
    where: {
      projectId: product.projectId,
      sku: product.parentSku,
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ]
    }
  });

  if (!parent) throw new Error("Produto pai da variacao nao encontrado.");
  return parent;
}

export async function getActiveCompetitorSelections(productId: string): Promise<CuratedCompetitorSelection[]> {
  const competitorSet = await prisma.productMlCompetitorSet.findUnique({
    where: { rootProductReviewId: productId },
    select: { id: true, status: true, refreshFlowId: true }
  });
  if (
    !competitorSet ||
    competitorSet.status !== "active" ||
    !hasNonBlankText(competitorSet.refreshFlowId)
  ) {
    return [];
  }

  const selections = await prisma.productMlCompetitorSelection.findMany({
    where: {
      competitorSetId: competitorSet.id,
      isActive: true,
      lastCapturedPrice: { not: null },
      lastCaptureStatus: "updated",
      lastRefreshFlowId: competitorSet.refreshFlowId
    },
    select: {
      id: true,
      mlItemId: true,
      sellerId: true,
      catalogProductId: true,
      title: true,
      permalink: true,
      imageUrl: true,
      isActive: true,
      lastCapturedPrice: true,
      lastCapturedAt: true,
      lastCaptureStatus: true,
      lastRefreshFlowId: true
    }
  });

  return summarizeCompetitorEligibility(competitorSet, selections)
    .eligibleSelections
    .map(({ isActive: _isActive, ...selection }) => selection);
}

export function summarizeCompetitorEligibility<T extends CompetitorEligibilitySelection>(
  competitorSet: CompetitorEligibilitySet | null | undefined,
  selections: T[]
) {
  const activeFlowId = competitorSet?.status === "active" && hasNonBlankText(competitorSet.refreshFlowId)
    ? competitorSet.refreshFlowId
    : null;
  const eligibleSelections = activeFlowId
    ? selections.filter((selection) => (
        selection.isActive &&
        selection.lastCaptureStatus === "updated" &&
        selection.lastRefreshFlowId === activeFlowId &&
        typeof selection.lastCapturedPrice === "number" &&
        Number.isFinite(selection.lastCapturedPrice) &&
        selection.lastCapturedPrice > 0
      ))
    : [];
  const prices = eligibleSelections.map((selection) => selection.lastCapturedPrice as number);

  return {
    eligibleSelections,
    hasSuccessfulRefresh: eligibleSelections.length > 0,
    capturedAverage: prices.length
      ? prices.reduce((sum, price) => sum + price, 0) / prices.length
      : null
  };
}

function hasNonBlankText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
