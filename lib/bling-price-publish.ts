import { pendingPrice, priceChangeMessage, priceRequestSelect } from "./client-price-requests";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  BlingExternalError,
  findBlingProductStore,
  updateBlingProductStorePrice
} from "@/lib/bling-product-stores";
import {
  loadApprovalState,
  MAX_MARKETPLACE_PRICE_CENTS,
  type Marketplace
} from "@/lib/marketplace-pricing";
import {
  blingPricePushLeaseCutoff,
  isBlingPricePushLeaseActive
} from "@/lib/bling-price-lease";
import { prisma } from "@/lib/prisma";

export type PricePushPreviewItem = {
  listingCode?: string;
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

export type ExecutePushInput = {
  projectId: string;
  batchId: string;
  requestedById: string;
};

export type PricePushResult = {
  batchId: string;
  status: "success" | "partial" | "failed";
  items: Array<{
    id: string;
    status:
      | "sent"
      | "already_updated"
      | "missing_link"
      | "conflict"
      | "error";
    message: string | null;
  }>;
};

type PushResultItem = PricePushResult["items"][number] & {
  httpStatus: number | null;
  globalUnavailable: boolean;
  persistenceError: Error | null;
};

type ApprovedSelection = {
  id: string;
  projectId: string;
  marketplace: Marketplace;
  productReviewId: string;
  approvedPriceCents: number;
  inputHash: string;
  status: string;
  updatedAt: Date;
};

type PreviewProduct = {
  id: string;
  projectId: string | null;
  sku: string | null;
  blingProductId: string | null;
  relationType: string | null;
  parentSku: string | null;
  cost: number | null;
  updatedAt: Date;
};

type DraftItem = PricePushPreviewItem & {
  blingProductId: string | null;
  blingProductStoreId: string | null;
};

const PREVIEW_VALIDITY_MS = 10 * 60 * 1000;
const CONFLICT_MESSAGE =
  "Os dados mudaram durante a prévia. Refaça a prévia.";

export class BlingPricePreviewError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "BlingPricePreviewError";
  }
}

export class BlingPricePushError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly result?: PricePushResult
  ) {
    super(message);
    this.name = "BlingPricePushError";
  }
}

class PushLeaseLostError extends Error {}

export async function executeBlingPricePush(
  input: ExecutePushInput
): Promise<PricePushResult> {
  const batch = await prisma.blingPricePushBatch.findUnique({
    where: { id: input.batchId },
    include: {
      items: { orderBy: { createdAt: "asc" } }
    }
  });
  if (!batch) {
    throw new BlingPricePushError("Lote de preços não encontrado.", 404);
  }
  if (batch.projectId !== input.projectId) {
    throw pushConflict("O lote não pertence a este projeto.");
  }
  const now = new Date();
  const resumingStale =
    batch.status === "processing" &&
    !isBlingPricePushLeaseActive(batch.updatedAt, now);
  if (batch.status !== "preview" && !resumingStale) {
    throw pushConflict("Este lote já foi iniciado ou concluído.");
  }

  if (batch.status === "preview" && batch.expiresAt.getTime() <= now.getTime()) {
    await prisma.blingPricePushBatch.update({
      where: { id: batch.id },
      data: { status: "expired" }
    });
    throw pushConflict("A prévia expirou. Gere uma nova prévia.");
  }

  try {
    await prisma.$transaction(async (database) => {
      const transition = await database.blingPricePushBatch.updateMany({
        where: resumingStale
          ? {
              id: batch.id,
              projectId: input.projectId,
              status: "processing",
              updatedAt: { lte: blingPricePushLeaseCutoff(now) }
            }
          : {
              id: batch.id,
              projectId: input.projectId,
              status: "preview",
              expiresAt: { gt: now }
            },
        data: {
          status: "processing",
          attemptedAt: now,
          requestedById: input.requestedById
        }
      });
      if (transition.count !== 1) {
        throw pushConflict("Este lote já foi iniciado ou expirou.");
      }
      if (!await pushConfigMatches(batch, database)) {
        throw pushConflict(
          "A configuração do canal mudou. Gere uma nova prévia."
        );
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof BlingPricePushError) throw error;
    if (isSerializableConflict(error)) {
      throw pushConflict(
        "A configuração ou o lote mudou durante o envio. Tente novamente."
      );
    }
    throw error;
  }

  let results: PushResultItem[] | null = null;
  try {
    const storeId = parseBlingId(batch.blingStoreId);
    if (storeId === null) {
      results = await mapWithConcurrency(batch.items, 2, (item) =>
        assertPushLease(batch.id, now).then(() => completePushItem(
          batch.id,
          now,
          item.id,
          {
            id: item.id,
            status: "error",
            message: "ID da loja Bling inválido.",
            httpStatus: null,
            globalUnavailable: false
          },
          new Date()
        ))
      );
    } else {
      results = await mapWithConcurrency(
        batch.items,
        2,
        async (item) => {
          await assertPushLease(batch.id, now);
          return processPushItem({
            projectId: input.projectId,
            marketplace: batch.marketplace as Marketplace,
            storeId,
            batchId: batch.id,
            previewedAt: batch.previewedAt,
            leaseToken: now,
            item
          }).catch((error: unknown) => {
            if (error instanceof PushLeaseLostError) throw error;
            return completePushItem(batch.id, now, item.id, {
              id: item.id,
              status: "error",
              message: errorMessage(
                error,
                "Erro inesperado ao processar o item."
              ),
              httpStatus: externalDetails(error).httpStatus,
              globalUnavailable:
                externalDetails(error).globalUnavailable
            }, new Date());
          });
        }
      );
    }

    if (results.some((item) => item.persistenceError !== null)) {
      const result = await finishPersistenceFailureBatch(
        batch.id,
        results,
        new Date(),
        now
      );
      throw new BlingPricePushError(
        "O lote foi processado, mas sua auditoria não pôde ser concluída.",
        503,
        result
      );
    }
    const result = await finishPushBatch(batch.id, results, new Date(), now);
    const externalOutage =
      results.length > 0 &&
      results.every((item) =>
        item.status === "error" && item.globalUnavailable
      );
    if (externalOutage) {
      throw new BlingPricePushError(
        "Bling indisponível para processar o lote.",
        502,
        result
      );
    }
    return result;
  } catch (error) {
    if (error instanceof BlingPricePushError) throw error;
    if (error instanceof PushLeaseLostError) {
      throw pushConflict(
        "O lease deste envio foi perdido. Nenhuma nova escrita foi iniciada."
      );
    }
    const recovery = results ??
      batch.items.map((item) => ({
        id: item.id,
        status: item.status === "sent" ? "sent" as const : "error" as const,
        message: item.status === "sent"
          ? null
          : errorMessage(error, "Falha inesperada no envio."),
        httpStatus: null,
        globalUnavailable: false,
        persistenceError: null
      }));
    const result = buildPushResult(batch.id, "failed", recovery);
    await bestEffortFailBatch(batch.id, recovery, new Date(), now);
    throw new BlingPricePushError(
      "Não foi possível concluir a auditoria do lote.",
      503,
      result
    );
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
  const approvalIds = [...new Set(input.approvalIds)];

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
    },
    select: {
      id: true,
      projectId: true,
      marketplace: true,
      blingStoreId: true,
      blingStoreName: true,
      updatedAt: true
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
  for (const approvalId of approvalIds) {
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
      approval.id !== approvalId ||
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
    if (
      typeof approval.id !== "string" ||
      typeof approval.projectId !== "string" ||
      typeof approval.productReviewId !== "string" ||
      typeof approval.inputHash !== "string" ||
      approval.status !== "approved" ||
      !(approval.updatedAt instanceof Date)
    ) {
      throw new BlingPricePreviewError(
        "A aprovação não possui snapshot válido.",
        422
      );
    }
    approvals.push({
      id: approval.id,
      projectId: approval.projectId,
      marketplace: input.marketplace,
      productReviewId: approval.productReviewId,
      approvedPriceCents: approval.approvedPriceCents,
      inputHash: approval.inputHash,
      status: approval.status,
      updatedAt: approval.updatedAt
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
        relationType: true,
        parentSku: true,
        cost: true,
        updatedAt: true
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
            relationType: true,
            parentSku: true,
            cost: true,
            updatedAt: true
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

  const batch = await prisma.$transaction(async (tx) => {
    const currentConfig = await tx.projectMarketplaceConfig.findUnique({
      where: {
        projectId_marketplace: {
          projectId: input.projectId,
          marketplace: input.marketplace
        }
      },
      select: {
        id: true,
        projectId: true,
        marketplace: true,
        blingStoreId: true,
        blingStoreName: true,
        updatedAt: true
      }
    });
    if (!sameConfig(config, currentConfig)) throw conflictError();

    const currentApprovals =
      await tx.marketplacePriceApproval.findMany({
        where: { id: { in: approvals.map((approval) => approval.id) } },
        select: {
          id: true,
          projectId: true,
          productReviewId: true,
          ...priceRequestSelect,
          approvedPriceCents: true,
          inputHash: true,
          status: true,
          updatedAt: true
        }
      });
    if (!sameApprovals(approvals, currentApprovals)) {
      throw conflictError();
    }

    const blocked = new Set(currentApprovals.filter(a => pendingPrice(a)).map(a => a.productReviewId));
    for (const item of items) {
      if (blocked.has(item.parentProductReviewId)) {
        item.status = "error";
        item.message = priceChangeMessage;
      }
    }

    for (const group of groups) {
      const currentParent = await tx.productReview.findUnique({
        where: { id: group.parent.id },
        select: {
          id: true,
          projectId: true,
          sku: true,
          blingProductId: true,
          relationType: true,
          parentSku: true,
          cost: true,
          updatedAt: true
        }
      });
      if (!sameParent(group.parent, currentParent)) {
        throw conflictError();
      }
      const currentVariations = group.parent.sku
        ? await tx.productReview.findMany({
            where: {
              projectId: input.projectId,
              parentSku: group.parent.sku,
              relationType: "variation"
            },
            select: {
              id: true,
              projectId: true,
              sku: true,
              blingProductId: true,
              relationType: true,
              parentSku: true,
              cost: true,
              updatedAt: true
            },
            orderBy: { createdAt: "asc" }
          })
        : [];
      if (!sameVariations(group.products.slice(1), currentVariations)) {
        throw conflictError();
      }
    }

    return tx.blingPricePushBatch.create({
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
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable
  }).catch((error: unknown) => {
    if (isSerializableConflict(error)) throw conflictError();
    throw error;
  });

  return {
    batchId: batch.id,
    expiresAt: expiresAt.toISOString(),
    items: items.map((item) => ({
      id: item.id,
      parentProductReviewId: item.parentProductReviewId,
      productReviewId: item.productReviewId,
      sku: item.sku,
      listingCode: item.listingCode,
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
      listingCode: String(lookup.binding.codigo ?? "").trim(),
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

function sameConfig(
  expected: {
    id: string;
    projectId: string;
    marketplace: string;
    blingStoreId: string | null;
    blingStoreName: string | null;
    updatedAt: Date;
  },
  current: typeof expected | null
): boolean {
  return current !== null &&
    expected.id === current.id &&
    expected.projectId === current.projectId &&
    expected.marketplace === current.marketplace &&
    expected.blingStoreId === current.blingStoreId &&
    expected.blingStoreName === current.blingStoreName &&
    sameDate(expected.updatedAt, current.updatedAt);
}

function sameApprovals(
  expected: ApprovedSelection[],
  current: Array<{
    id: string;
    projectId: string;
    productReviewId: string;
    marketplace: string;
    approvedPriceCents: number;
    inputHash: string;
    status: string;
    updatedAt: Date;
  }>
): boolean {
  if (expected.length !== current.length) return false;
  const currentById = new Map(current.map((approval) => [
    approval.id,
    approval
  ]));
  return expected.every((approval) => {
    const candidate = currentById.get(approval.id);
    return candidate !== undefined &&
      approval.projectId === candidate.projectId &&
      approval.productReviewId === candidate.productReviewId &&
      approval.marketplace === candidate.marketplace &&
      approval.approvedPriceCents === candidate.approvedPriceCents &&
      approval.inputHash === candidate.inputHash &&
      approval.status === candidate.status &&
      sameDate(approval.updatedAt, candidate.updatedAt);
  });
}

function sameParent(
  expected: PreviewProduct,
  current: PreviewProduct | null
): boolean {
  return current !== null &&
    expected.id === current.id &&
    expected.projectId === current.projectId &&
    expected.sku === current.sku &&
    expected.blingProductId === current.blingProductId &&
    expected.relationType === current.relationType &&
    expected.parentSku === current.parentSku &&
    expected.cost === current.cost &&
    sameDate(expected.updatedAt, current.updatedAt);
}

function sameVariations(
  expected: PreviewProduct[],
  current: PreviewProduct[]
): boolean {
  if (expected.length !== current.length) return false;
  const currentById = new Map(current.map((variation) => [
    variation.id,
    variation
  ]));
  return expected.every((variation) => {
    const candidate = currentById.get(variation.id);
    return candidate !== undefined &&
      variation.projectId === candidate.projectId &&
      variation.sku === candidate.sku &&
      variation.blingProductId === candidate.blingProductId &&
      variation.relationType === candidate.relationType &&
      variation.parentSku === candidate.parentSku &&
      sameDate(variation.updatedAt, candidate.updatedAt);
  });
}

function sameDate(left: Date, right: Date): boolean {
  return left.getTime() === right.getTime();
}

function conflictError(): BlingPricePreviewError {
  return new BlingPricePreviewError(CONFLICT_MESSAGE, 409);
}

function isSerializableConflict(error: unknown): boolean {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034";
}

async function processPushItem(input: {
  projectId: string;
  marketplace: Marketplace;
  storeId: number;
  batchId: string;
  previewedAt: Date;
  leaseToken: Date;
  item: {
    id: string;
    parentProductReviewId: string | null;
    blingProductId: string | null;
    blingProductStoreId: string | null;
    oldPriceCents: number | null;
    oldPromotionalPriceCents: number | null;
    newPriceCents: number;
    status: string;
    errorMessage: string | null;
  };
}): Promise<PushResultItem> {
  const { item } = input;
  const attemptedAt = new Date();
  const complete = (
    result: Omit<PushResultItem, "persistenceError">,
    confirmedAt: Date | null = null
  ) => completePushItem(
    input.batchId,
    input.leaseToken,
    item.id,
    result,
    attemptedAt,
    confirmedAt
  );
  if (item.status === "sent") {
    return {
      id: item.id,
      status: "sent",
      message: null,
      httpStatus: null,
      globalUnavailable: false,
      persistenceError: null
    };
  }

  const productId = parseBlingId(item.blingProductId);
  if (!item.parentProductReviewId || productId === null) {
    return complete({
      id: item.id,
      status: "missing_link",
      message: "Produto sem ID válido para publicação no Bling.",
      httpStatus: null,
      globalUnavailable: false
    });
  }

  const approvalKey = { projectId: input.projectId, productReviewId: item.parentProductReviewId, marketplace: input.marketplace };
  const readApproval = () => prisma.marketplacePriceApproval.findUnique({
    where: { projectId_productReviewId_marketplace: approvalKey },
    select: { id: true, updatedAt: true, ...priceRequestSelect }
  });
  let initialApproval;
  try {
    const approval = await readApproval();
    if (!approval || pendingPrice(approval)) {
      return complete({
        id: item.id, status: "error", message: approval ? priceChangeMessage : "Aprovação ausente ou revogada.",
        httpStatus: null, globalUnavailable: false
      });
    }
    if (approval.approvedAt > input.previewedAt) {
      return complete({ id: item.id, status: "error", message: "A proposta mudou. Gere uma nova prévia.",
        httpStatus: null, globalUnavailable: false });
    }
    initialApproval = approval;
    const state = await loadApprovalState(approval.id);
    if (
      state.status !== "approved" ||
      state.approval.projectId !== input.projectId ||
      state.approval.productReviewId !== item.parentProductReviewId ||
      state.approval.marketplace !== input.marketplace ||
      state.approval.approvedPriceCents !== item.newPriceCents ||
      state.approval.status !== "approved"
    ) {
      return complete({
        id: item.id,
        status: "error",
        message: state.status === "stale"
          ? state.reason
          : "A aprovação não é mais válida para este item.",
        httpStatus: null,
        globalUnavailable: false
      });
    }
  } catch (error) {
    return complete({
      id: item.id,
      status: "error",
      message: errorMessage(error, "Não foi possível validar a aprovação."),
      httpStatus: null,
      globalUnavailable: false
    });
  }

  let lookup;
  try {
    lookup = await findBlingProductStore(
      input.projectId,
      productId,
      input.storeId
    );
  } catch (error) {
    await assertPushLease(input.batchId, input.leaseToken);
    const details = externalDetails(error);
    return complete({
      id: item.id,
      status: "error",
      message: errorMessage(
        error,
        "Erro ao consultar vínculo produto-loja no Bling."
      ),
      httpStatus: details.httpStatus,
      globalUnavailable: details.globalUnavailable
    });
  }

  await assertPushLease(input.batchId, input.leaseToken);
  if (lookup.status === "missing") {
    return complete({
      id: item.id,
      status: "missing_link",
      message: "Vínculo produto-loja não encontrado no Bling.",
      httpStatus: null,
      globalUnavailable: false
    });
  }
  if (lookup.status === "ambiguous") {
    return complete({
      id: item.id,
      status: "error",
      message: "Mais de um vínculo produto-loja encontrado no Bling.",
      httpStatus: null,
      globalUnavailable: false
    });
  }

  const currentPriceCents = toCents(lookup.binding.preco);
  const currentPromotionalPriceCents = toCents(
    lookup.binding.precoPromocional
  );
  if (lookup.binding.id !== item.blingProductStoreId) {
    return complete({
      id: item.id,
      status: "conflict",
      message: "O vínculo no Bling mudou desde a prévia.",
      httpStatus: null,
      globalUnavailable: false
    });
  }
  if (
    currentPriceCents === item.newPriceCents &&
    currentPromotionalPriceCents === 0
  ) {
    return complete({
      id: item.id,
      status: "already_updated",
      message: null,
      httpStatus: null,
      globalUnavailable: false
    }, new Date());
  }
  if (
    currentPriceCents !== item.oldPriceCents ||
    currentPromotionalPriceCents !== item.oldPromotionalPriceCents
  ) {
    return complete({
      id: item.id,
      status: "conflict",
      message: "O preço no Bling mudou desde a prévia.",
      httpStatus: null,
      globalUnavailable: false
    });
  }

  await assertPushLease(input.batchId, input.leaseToken);
  try {
    // Desabilitar o modo multiloja não libera uma gravação que ficou sem resposta.
    const openPlan = await prisma.blingPricePlan.findFirst({
      where: { projectId: input.projectId, productId: item.parentProductReviewId,
        marketplace: input.marketplace, status: { in: ["processing", "uncertain"] } },
      select: { id: true }
    });
    if (openPlan) {
      return complete({ id: item.id, status: "error", message: "Confira o envio multiloja pendente antes de reenviar.",
        httpStatus: null, globalUnavailable: false });
    }
    const current = await readApproval();
    if (!current || current.id !== initialApproval.id || pendingPrice(current) ||
        current.updatedAt.getTime() !== initialApproval.updatedAt.getTime()) {
      return complete({ id: item.id, status: "error",
        message: current && pendingPrice(current) ? priceChangeMessage : CONFLICT_MESSAGE,
        httpStatus: null, globalUnavailable: false });
    }
    await assertPushLease(input.batchId, input.leaseToken);
    const updated = await updateBlingProductStorePrice({
      projectId: input.projectId,
      binding: lookup.binding,
      approvedPriceCents: item.newPriceCents
    });
    return complete({
      id: item.id,
      status: "sent",
      message: null,
      httpStatus: updated.httpStatus ?? null,
      globalUnavailable: false
    }, new Date());
  } catch (error) {
    if (error instanceof PushLeaseLostError) throw error;
    const details = externalDetails(error);
    return complete({
      id: item.id,
      status: "error",
      message: errorMessage(error, "Erro ao atualizar preço no Bling."),
      httpStatus: details.httpStatus,
      globalUnavailable: details.globalUnavailable
    });
  }
}

async function completePushItem(
  batchId: string,
  leaseToken: Date,
  id: string,
  result: Omit<PushResultItem, "persistenceError">,
  attemptedAt: Date,
  confirmedAt: Date | null = null
): Promise<PushResultItem> {
  const persist = (data: Record<string, unknown>) =>
    prisma.$transaction(async (database) => {
      const lease = await database.blingPricePushBatch.updateMany({
        where: {
          id: batchId,
          status: "processing",
          attemptedAt: leaseToken
        },
        data: { attemptedAt: leaseToken }
      });
      if (lease.count !== 1) {
        throw new PushLeaseLostError("Lease de publicação perdido.");
      }
      await database.blingPricePushItem.update({
        where: { id },
        data
      });
    }, { isolationLevel: "Serializable" });

  try {
    await persist({
      status: result.status,
      newPromotionalPriceCents: 0,
      httpStatus: result.httpStatus,
      errorMessage: result.message,
      attemptedAt,
      confirmedAt
    });
    return { ...result, persistenceError: null };
  } catch (error) {
    if (error instanceof PushLeaseLostError) throw error;
    const auditMessage = result.status === "sent"
      ? "Atualização confirmada no Bling, mas houve falha ao persistir a auditoria original do item."
      : `Resultado ${result.status} obtido, mas houve falha ao persistir a auditoria original do item.`;
    try {
      await persist({
        status: "error",
        newPromotionalPriceCents: 0,
        httpStatus: result.httpStatus,
        errorMessage: auditMessage,
        attemptedAt,
        confirmedAt
      });
    } catch (fallbackError) {
      if (fallbackError instanceof PushLeaseLostError) throw fallbackError;
      // O batch será finalizado sem success e continuará bloqueando reenvio.
    }
    return {
      ...result,
      persistenceError: error instanceof Error
        ? error
        : new Error("Falha ao persistir auditoria do item.")
    };
  }
}

async function pushConfigMatches(batch: {
  projectId: string;
  marketplace: string;
  blingStoreId: string;
  blingStoreName: string | null;
  previewedAt: Date;
}, database: Pick<
  Prisma.TransactionClient,
  "projectMarketplaceConfig"
> = prisma): Promise<boolean> {
  const config = await database.projectMarketplaceConfig.findUnique({
    where: {
      projectId_marketplace: {
        projectId: batch.projectId,
        marketplace: batch.marketplace
      }
    },
    select: {
      blingStoreId: true,
      blingStoreName: true,
      updatedAt: true
    }
  });
  return config !== null &&
    config.blingStoreId === batch.blingStoreId &&
    config.blingStoreName === batch.blingStoreName &&
    config.updatedAt.getTime() <= batch.previewedAt.getTime();
}

async function finishPushBatch(
  batchId: string,
  results: PushResultItem[],
  confirmedAt: Date,
  leaseToken: Date
): Promise<PricePushResult> {
  const successItems = results.filter((item) =>
    item.status === "sent" || item.status === "already_updated"
  ).length;
  const failedItems = results.length - successItems;
  const status: PricePushResult["status"] =
    failedItems === 0 && successItems > 0
      ? "success"
      : successItems > 0
        ? "partial"
        : "failed";
  await prisma.blingPricePushBatch.update({
    where: {
      id: batchId,
      status: "processing",
      attemptedAt: leaseToken
    },
    data: {
      status,
      successItems,
      failedItems,
      confirmedAt
    }
  });
  return buildPushResult(batchId, status, results);
}

async function assertPushLease(
  batchId: string,
  leaseToken: Date
): Promise<void> {
  const heartbeat = await prisma.blingPricePushBatch.updateMany({
    where: {
      id: batchId,
      status: "processing",
      attemptedAt: leaseToken
    },
    data: { attemptedAt: leaseToken }
  });
  if (heartbeat.count !== 1) {
    throw new PushLeaseLostError("Lease de publicação perdido.");
  }
}

async function finishPersistenceFailureBatch(
  batchId: string,
  results: PushResultItem[],
  confirmedAt: Date,
  leaseToken: Date
): Promise<PricePushResult> {
  const durableSuccessItems = results.filter((item) =>
    item.persistenceError === null &&
    (item.status === "sent" || item.status === "already_updated")
  ).length;
  const failedItems = results.length - durableSuccessItems;
  const status: PricePushResult["status"] =
    durableSuccessItems > 0 ? "partial" : "failed";
  await prisma.blingPricePushBatch.update({
    where: {
      id: batchId,
      status: "processing",
      attemptedAt: leaseToken
    },
    data: {
      status,
      successItems: durableSuccessItems,
      failedItems,
      confirmedAt
    }
  });
  return buildPushResult(
    batchId,
    status,
    results.map((item) => item.persistenceError === null
      ? item
      : {
          ...item,
          message: item.message
            ? `${item.message} Falha ao persistir a auditoria do item.`
            : "Atualização confirmada, mas houve falha ao persistir a auditoria do item."
        })
  );
}

function buildPushResult(
  batchId: string,
  status: PricePushResult["status"],
  results: PushResultItem[]
): PricePushResult {
  return {
    batchId,
    status,
    items: results.map(({
      httpStatus: _httpStatus,
      globalUnavailable: _globalUnavailable,
      persistenceError: _persistenceError,
      ...item
    }) => item)
  };
}

async function bestEffortFailBatch(
  batchId: string,
  results: PushResultItem[],
  confirmedAt: Date,
  leaseToken: Date
): Promise<void> {
  const successItems = results.filter((item) =>
    item.status === "sent" || item.status === "already_updated"
  ).length;
  try {
    await prisma.blingPricePushBatch.update({
      where: {
        id: batchId,
        status: "processing",
        attemptedAt: leaseToken
      },
      data: {
        status: "failed",
        successItems,
        failedItems: results.length - successItems,
        confirmedAt
      }
    });
  } catch {
    // O CAS já impede reenvio; a recuperação do banco pode exigir reconciliação.
  }
}

function externalDetails(error: unknown): {
  httpStatus: number | null;
  globalUnavailable: boolean;
} {
  if (!(error instanceof BlingExternalError)) {
    return { httpStatus: null, globalUnavailable: false };
  }
  return {
    httpStatus: error.status,
    globalUnavailable:
      error.retryable && error.globalUnavailable
  };
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  mapper: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  async function worker() {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= values.length) return;
      results[index] = await mapper(values[index]);
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, values.length) },
      () => worker()
    )
  );
  return results;
}

function pushConflict(message: string): BlingPricePushError {
  return new BlingPricePushError(message, 409);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
