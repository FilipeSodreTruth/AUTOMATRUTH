import { randomUUID } from "node:crypto";
import { findBlingProductStore } from "@/lib/bling-product-stores";
import {
  loadApprovalState,
  MAX_MARKETPLACE_PRICE_CENTS,
  type Marketplace
} from "@/lib/marketplace-pricing";
import { prisma } from "@/lib/prisma";

export type PricePushPreviewItem = {
  id: string;
  parentProductReviewId: string;
  productReviewId: string;
  sku: string | null;
  oldPriceCents: number | null;
  oldPromotionalPriceCents: number | null;
  newPriceCents: number;
  newPromotionalPriceCents: 0;
  status:
    | "ready"
    | "already_updated"
    | "missing_link"
    | "missing_product_id"
    | "error";
  message: string | null;
};

export type PricePushPreview = {
  batchId: string;
  expiresAt: string;
  items: PricePushPreviewItem[];
};

export type PreviewInput = {
  projectId: string;
  marketplace: Marketplace;
  approvalIds: string[];
  requestedById: string;
};

type ApprovedSelection = {
  productReviewId: string;
  approvedPriceCents: number;
};

type PreviewProduct = {
  id: string;
  projectId: string | null;
  sku: string | null;
  blingProductId: string | null;
  relationType: string | null;
};

type DraftItem = PricePushPreviewItem & {
  blingProductId: string | null;
  blingProductStoreId: string | null;
};

const PREVIEW_VALIDITY_MS = 10 * 60 * 1000;

export class BlingPricePreviewError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "BlingPricePreviewError";
  }
}

export async function createBlingPricePreview(
  input: PreviewInput
): Promise<PricePushPreview> {
  if (input.approvalIds.length === 0) {
    throw new BlingPricePreviewError(
      "Selecione ao menos uma aprovação.",
      400
    );
  }

  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true, erp: true }
  });
  if (!project) {
    throw new BlingPricePreviewError("Projeto não encontrado.", 404);
  }
  if (project.erp !== "bling") {
    throw new BlingPricePreviewError(
      "A publicação de preços exige um projeto Bling.",
      422
    );
  }

  const config = await prisma.projectMarketplaceConfig.findUnique({
    where: {
      projectId_marketplace: {
        projectId: input.projectId,
        marketplace: input.marketplace
      }
    }
  });
  const storeId = parseBlingId(config?.blingStoreId);
  if (!config || storeId === null) {
    throw new BlingPricePreviewError(
      "Configure o canal do Bling para este marketplace.",
      422
    );
  }

  const approvals: ApprovedSelection[] = [];
  for (const approvalId of input.approvalIds) {
    const state = await loadApprovalState(approvalId);
    if (state.status === "stale") {
      throw new BlingPricePreviewError(state.reason, 422);
    }
    if (state.status === "missing") {
      throw new BlingPricePreviewError(
        "Aprovação ausente ou revogada.",
        422
      );
    }
    const approval = state.approval;
    if (
      approval.projectId !== input.projectId ||
      approval.marketplace !== input.marketplace
    ) {
      throw new BlingPricePreviewError(
        "A aprovação não pertence a este projeto e marketplace.",
        422
      );
    }
    if (
      !Number.isSafeInteger(approval.approvedPriceCents) ||
      approval.approvedPriceCents <= 0 ||
      approval.approvedPriceCents > MAX_MARKETPLACE_PRICE_CENTS
    ) {
      throw new BlingPricePreviewError(
        "Preço aprovado fora do intervalo aceito.",
        422
      );
    }
    if (typeof approval.productReviewId !== "string") {
      throw new BlingPricePreviewError(
        "A aprovação não possui produto válido.",
        422
      );
    }
    approvals.push({
      productReviewId: approval.productReviewId,
      approvedPriceCents: approval.approvedPriceCents
    });
  }

  const groups: Array<{
    parent: PreviewProduct;
    products: PreviewProduct[];
    approvedPriceCents: number;
  }> = [];
  for (const approval of approvals) {
    const parent = await prisma.productReview.findUnique({
      where: { id: approval.productReviewId },
      select: {
        id: true,
        projectId: true,
        sku: true,
        blingProductId: true,
        relationType: true
      }
    }) as PreviewProduct | null;
    if (
      !parent ||
      parent.projectId !== input.projectId ||
      parent.relationType === "variation"
    ) {
      throw new BlingPricePreviewError(
        "Produto-pai da aprovação não encontrado.",
        422
      );
    }
    const variations = parent.sku
      ? await prisma.productReview.findMany({
          where: {
            projectId: input.projectId,
            parentSku: parent.sku,
            relationType: "variation"
          },
          select: {
            id: true,
            projectId: true,
            sku: true,
            blingProductId: true,
            relationType: true
          },
          orderBy: { createdAt: "asc" }
        }) as PreviewProduct[]
      : [];
    groups.push({
      parent,
      products: [parent, ...variations],
      approvedPriceCents: approval.approvedPriceCents
    });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + PREVIEW_VALIDITY_MS);
  const items: DraftItem[] = [];
  for (const group of groups) {
    for (const product of group.products) {
      items.push(await previewProduct({
        projectId: input.projectId,
        storeId,
        parentProductReviewId: group.parent.id,
        product,
        approvedPriceCents: group.approvedPriceCents
      }));
    }
  }

  const batch = await prisma.blingPricePushBatch.create({
    data: {
      projectId: input.projectId,
      marketplace: input.marketplace,
      blingStoreId: config.blingStoreId!,
      blingStoreName: config.blingStoreName,
      requestedById: input.requestedById,
      status: "preview",
      totalItems: items.length,
      readyItems: items.filter((item) => item.status === "ready").length,
      successItems: 0,
      failedItems: 0,
      previewedAt: now,
      expiresAt,
      items: {
        create: items.map((item) => ({
          id: item.id,
          parentProductReviewId: item.parentProductReviewId,
          productReviewId: item.productReviewId,
          blingProductId: item.blingProductId,
          blingProductStoreId: item.blingProductStoreId,
          oldPriceCents: item.oldPriceCents,
          oldPromotionalPriceCents: item.oldPromotionalPriceCents,
          newPriceCents: item.newPriceCents,
          newPromotionalPriceCents: item.newPromotionalPriceCents,
          status: item.status,
          errorMessage: item.message,
          previewedAt: now
        }))
      }
    }
  });

  return {
    batchId: batch.id,
    expiresAt: expiresAt.toISOString(),
    items: items.map((item) => ({
      id: item.id,
      parentProductReviewId: item.parentProductReviewId,
      productReviewId: item.productReviewId,
      sku: item.sku,
      oldPriceCents: item.oldPriceCents,
      oldPromotionalPriceCents: item.oldPromotionalPriceCents,
      newPriceCents: item.newPriceCents,
      newPromotionalPriceCents: item.newPromotionalPriceCents,
      status: item.status,
      message: item.message
    }))
  };
}

async function previewProduct(input: {
  projectId: string;
  storeId: number;
  parentProductReviewId: string;
  product: PreviewProduct;
  approvedPriceCents: number;
}): Promise<DraftItem> {
  const base = {
    id: randomUUID(),
    parentProductReviewId: input.parentProductReviewId,
    productReviewId: input.product.id,
    sku: input.product.sku,
    oldPriceCents: null,
    oldPromotionalPriceCents: null,
    newPriceCents: input.approvedPriceCents,
    newPromotionalPriceCents: 0 as const,
    blingProductId: input.product.blingProductId,
    blingProductStoreId: null
  };
  const productId = parseBlingId(input.product.blingProductId);
  if (productId === null) {
    return {
      ...base,
      status: "missing_product_id",
      message: "Produto sem ID do Bling."
    };
  }

  try {
    const lookup = await findBlingProductStore(
      input.projectId,
      productId,
      input.storeId
    );
    if (lookup.status === "missing") {
      return {
        ...base,
        status: "missing_link",
        message: "Vínculo produto-loja não encontrado no Bling."
      };
    }
    if (lookup.status === "ambiguous") {
      return {
        ...base,
        status: "error",
        message: "Mais de um vínculo produto-loja encontrado no Bling."
      };
    }

    const oldPriceCents = toCents(lookup.binding.preco);
    const oldPromotionalPriceCents = toCents(
      lookup.binding.precoPromocional
    );
    const alreadyUpdated =
      oldPriceCents === input.approvedPriceCents &&
      oldPromotionalPriceCents === 0;
    return {
      ...base,
      blingProductStoreId: lookup.binding.id,
      oldPriceCents,
      oldPromotionalPriceCents,
      status: alreadyUpdated ? "already_updated" : "ready",
      message: null
    };
  } catch (error) {
    return {
      ...base,
      status: "error",
      message: error instanceof Error
        ? error.message
        : "Erro ao consultar vínculo produto-loja no Bling."
    };
  }
}

function parseBlingId(value: string | null | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function toCents(value: number): number {
  return Math.round(value * 100);
}
