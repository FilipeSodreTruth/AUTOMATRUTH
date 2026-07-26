import type { ProductReview } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type ProductIdentity = Pick<ProductReview, "id" | "projectId" | "sku" | "gtin" | "brand" | "originalName" | "parentSku" | "relationType">;

export type BrowserCompetitorSelection = {
  mlItemId: string;
  sellerId?: string;
  catalogProductId?: string;
  title?: string;
  permalink: string;
  imageUrl?: string;
  price?: number;
  attributes?: string;
  rawData?: string;
};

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

export type UpsertCompetitorSelectionsInput = {
  rootProductId: string;
  actor: { id: string; email: string };
  flowId?: string;
  selections: BrowserCompetitorSelection[];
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

export function fingerprintPricingIdentity(product: Pick<ProductReview, "sku" | "gtin" | "brand" | "originalName" | "parentSku" | "relationType">): string {
  return JSON.stringify({
    sku: normalizeIdentityValue(product.sku),
    gtin: normalizeIdentityValue(product.gtin),
    brand: normalizeIdentityValue(product.brand),
    originalName: normalizeIdentityValue(product.originalName),
    parentSku: normalizeIdentityValue(product.parentSku),
    relationType: normalizeIdentityValue(product.relationType)
  });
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

export async function upsertCuratedCompetitorSelections(input: UpsertCompetitorSelectionsInput): Promise<CuratedCompetitorSelection[]> {
  return prisma.$transaction(async (tx) => {
    const rootProduct = await tx.productReview.findUnique({ where: { id: input.rootProductId } });
    if (!rootProduct) throw new Error("Produto raiz nao encontrado.");
    if (rootProduct.relationType === "variation") {
      throw new Error("Conjunto de concorrentes deve pertencer ao produto pai.");
    }

    const competitorSet = await tx.productMlCompetitorSet.upsert({
      where: { rootProductReviewId: input.rootProductId },
      create: {
        rootProductReviewId: input.rootProductId,
        identityFingerprint: fingerprintPricingIdentity(rootProduct)
      },
      update: {
        identityFingerprint: fingerprintPricingIdentity(rootProduct)
      }
    });

    const selectedItemIds = input.selections.map((selection) => selection.mlItemId);
    const capturedAt = new Date();
    const validCaptureCount = input.flowId
      ? input.selections.filter((selection) => typeof selection.price === "number" && Number.isFinite(selection.price) && selection.price > 0).length
      : 0;

    await tx.productMlCompetitorSelection.updateMany({
      where: {
        competitorSetId: competitorSet.id,
        isActive: true,
        ...(selectedItemIds.length ? { mlItemId: { notIn: selectedItemIds } } : {})
      },
      data: { isActive: false }
    });

    const persisted = await Promise.all(input.selections.map((selection) => {
      const capturedAt = typeof selection.price === "number" ? new Date() : undefined;
      const selectionData = {
        sellerId: selection.sellerId,
        catalogProductId: selection.catalogProductId,
        title: selection.title,
        permalink: selection.permalink,
        imageUrl: selection.imageUrl,
        attributes: selection.attributes,
        rawData: selection.rawData,
        isActive: true,
        selectedById: input.actor.id,
        selectedByEmail: input.actor.email,
        selectedAt: new Date(),
        refreshFlowId: null
      };
      const initialCaptureIsUsable = Boolean(
        input.flowId && capturedAt && typeof selection.price === "number" && Number.isFinite(selection.price) && selection.price > 0
      );
      const captureData = initialCaptureIsUsable
        ? {
            lastCapturedPrice: selection.price,
            lastCapturedAt: capturedAt,
            lastCaptureStatus: "updated",
            lastRefreshFlowId: input.flowId
          }
        : capturedAt
          ? { lastCapturedPrice: selection.price, lastCapturedAt: capturedAt, lastCaptureStatus: "captured", lastRefreshFlowId: null }
        : {};

      return tx.productMlCompetitorSelection.upsert({
        where: {
          competitorSetId_mlItemId: {
            competitorSetId: competitorSet.id,
            mlItemId: selection.mlItemId
          }
        },
        create: {
          competitorSetId: competitorSet.id,
          mlItemId: selection.mlItemId,
          ...selectionData,
          ...captureData
        },
        update: { ...selectionData, ...captureData }
      });
    }));

    if (input.flowId) {
      await tx.productMlCompetitorSet.update({
        where: { id: competitorSet.id },
        data: validCaptureCount > 0
          ? {
              status: "active",
              refreshFlowId: input.flowId,
              refreshExpectedCount: validCaptureCount,
              refreshCompletedCount: validCaptureCount,
              lastRefreshedAt: capturedAt
            }
          : {
              status: "needs_review",
              refreshFlowId: null,
              refreshExpectedCount: 0,
              refreshCompletedCount: 0
            }
      });
    }

    return persisted;
  });
}

function normalizeIdentityValue(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/g, " ").toLowerCase();
  return normalized || null;
}

function hasNonBlankText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
