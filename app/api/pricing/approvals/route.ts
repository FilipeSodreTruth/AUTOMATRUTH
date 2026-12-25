import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import {
  centsToMoney,
  deriveMarketplaceApprovalSnapshot,
  MarketplaceApprovalError,
  MAX_MARKETPLACE_PRICE_CENTS,
  type Marketplace,
  type MarketplaceApprovalSnapshot
} from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

type ApprovalBody = {
  pricingProductResultId: string;
  approvedPriceCents: number;
  pricingListingScenarioId: string | null;
};

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const body = parseBody(await request.json().catch(() => null));
  if (!body) {
    return NextResponse.json(
      {
        ok: false,
        error:
          `Preço deve ser informado em centavos inteiros entre 1 e ${MAX_MARKETPLACE_PRICE_CENTS}.`
      },
      { status: 400 }
    );
  }

  try {
    const marketplace = await readApprovalMarketplace(
      body.pricingProductResultId,
      (project) => ensureProjectAccess(user, project)
    );
    let approval;
    if (marketplace === "shopee" || marketplace === "tiktok") {
      approval = await prisma.$transaction(async (database) => {
        const snapshot = await deriveMarketplaceApprovalSnapshot({
          ...body,
          mode: "strict-approval",
          database,
          authorizeProject: (project) => ensureProjectAccess(user, project)
        });
        return persistApproval(database, snapshot, user.id);
      }, { isolationLevel: "Serializable" });
    } else {
      const snapshot = await deriveMarketplaceApprovalSnapshot({
        ...body,
        mode: "strict-approval",
        authorizeProject: (project) => ensureProjectAccess(user, project)
      });
      approval = await prisma.$transaction(async (database) => {
        const current = await deriveMarketplaceApprovalSnapshot({
          ...body,
          mode: "strict-approval",
          database,
          authorizeProject: (project) => ensureProjectAccess(user, project),
          authoritativeCalculation: snapshot.calculation
        });
        if (current.sourceHash !== snapshot.sourceHash) {
          throw new MarketplaceApprovalError(
            "Os dados mudaram durante a cotação. Tente novamente.",
            409
          );
        }
        return persistApproval(database, current, user.id);
      }, { isolationLevel: "Serializable" });
    }
    return NextResponse.json({ ok: true, approval });
  } catch (error) {
    if (error instanceof MarketplaceApprovalError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof RangeError) {
      return NextResponse.json(
        { ok: false, error: "Preço inválido." },
        { status: 400 }
      );
    }
    if (isSerializableConflict(error)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Os dados mudaram durante a aprovação. Tente novamente."
        },
        { status: 409 }
      );
    }
    throw error;
  }
}

async function readApprovalMarketplace(
  pricingProductResultId: string,
  authorizeProject: (project: { id: string; ownerId: string }) => boolean | Promise<boolean>
): Promise<Marketplace> {
  const result = await prisma.pricingProductResult.findUnique({
    where: { id: pricingProductResultId },
    select: {
      pricingRun: {
        select: {
          marketplace: true,
          project: { select: { id: true, ownerId: true } }
        }
      }
    }
  });
  const project = result?.pricingRun.project;
  if (!project || !(await authorizeProject(project))) {
    throw new MarketplaceApprovalError(
      "Resultado não encontrado.",
      404
    );
  }
  const marketplace = result.pricingRun.marketplace;
  if (
    marketplace !== "mercado_livre" &&
    marketplace !== "shopee" &&
    marketplace !== "tiktok"
  ) {
    throw new MarketplaceApprovalError(
      "Marketplace da rodada inválido.",
      422
    );
  }
  return marketplace;
}

async function persistApproval(
  database: Pick<Prisma.TransactionClient, "marketplacePriceApproval" | "productReview">,
  snapshot: MarketplaceApprovalSnapshot,
  approvedById: string
) {
  const now = new Date();
  const data = {
    pricingProductResultId: snapshot.pricingProductResultId,
    pricingListingScenarioId: snapshot.pricingListingScenarioId,
    approvedPriceCents: snapshot.approvedPriceCents,
    inputHash: snapshot.inputHash,
    policyVersion: snapshot.policyVersion,
    calculationSnapshot: JSON.stringify({
      marketplace: snapshot.marketplace,
      projectId: snapshot.projectId,
      productReviewId: snapshot.productReviewId,
      approvedPriceCents: snapshot.approvedPriceCents,
      costCents: snapshot.costCents,
      policyVersion: snapshot.policyVersion,
      storeId: snapshot.storeId,
      calculation: snapshot.calculation,
      variations: snapshot.variations
    }),
    status: "approved",
    approvedById,
    approvedAt: now,
    invalidatedAt: null
  };
  const approval = await database.marketplacePriceApproval.upsert({
    where: {
      projectId_productReviewId_marketplace: {
        projectId: snapshot.projectId,
        productReviewId: snapshot.productReviewId,
        marketplace: snapshot.marketplace
      }
    },
    create: {
      projectId: snapshot.projectId,
      productReviewId: snapshot.productReviewId,
      marketplace: snapshot.marketplace,
      ...data
    },
    update: data
  });
  await database.productReview.update({
    where: { id: snapshot.productReviewId },
    data: { price: centsToMoney(snapshot.approvedPriceCents) }
  });
  return approval;
}

function isSerializableConflict(
  error: unknown
): error is { code: "P2034" } {
  return Boolean(
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2034"
  );
}

function parseBody(value: unknown): ApprovalBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const pricingProductResultId =
    typeof body.pricingProductResultId === "string"
      ? body.pricingProductResultId.trim()
      : "";
  const approvedPriceCents = body.approvedPriceCents;
  const pricingListingScenarioId =
    body.pricingListingScenarioId === null
      ? null
      : typeof body.pricingListingScenarioId === "string"
        ? body.pricingListingScenarioId.trim()
        : undefined;
  if (
    !pricingProductResultId ||
    !Number.isSafeInteger(approvedPriceCents) ||
    (approvedPriceCents as number) <= 0 ||
    (approvedPriceCents as number) > MAX_MARKETPLACE_PRICE_CENTS ||
    pricingListingScenarioId === undefined
  ) {
    return null;
  }
  return {
    pricingProductResultId,
    approvedPriceCents: approvedPriceCents as number,
    pricingListingScenarioId
  };
}
