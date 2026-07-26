import { NextResponse } from "next/server";

import {
  getActiveCompetitorSelections,
  resolvePricingRoot
} from "@/lib/pricing-competitor-set";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const access = await loadAccessibleRoot(context);
  if (!access.ok) return access.response;

  const [competitorSet, activeSelections] = await Promise.all([
    prisma.productMlCompetitorSet.findUnique({
      where: { rootProductReviewId: access.root.id },
      include: {
        selections: {
          orderBy: [{ isActive: "desc" }, { selectedAt: "asc" }]
        }
      }
    }),
    getActiveCompetitorSelections(access.root.id)
  ]);

  const capturedPrices = activeSelections
    .map((selection) => selection.lastCapturedPrice)
    .filter((price): price is number => typeof price === "number");
  const hasSuccessfulRefresh = Boolean(
    competitorSet?.selections.some((selection) =>
      selection.isActive &&
      typeof selection.lastCapturedPrice === "number" &&
      (selection.lastCaptureStatus === "updated" || selection.lastCaptureStatus === "captured")
    )
  );

  return NextResponse.json({
    ok: true,
    rootProductId: access.root.id,
    rootProductName: access.root.originalName.trim() || access.root.sku?.trim() || "Produto",
    status: competitorSet?.status || "needs_review",
    lastRefreshedAt: competitorSet?.lastRefreshedAt || null,
    version: competitorSet ? latestVersion(competitorSet) : null,
    hasSuccessfulRefresh,
    activeCount: competitorSet?.selections.filter((selection) => selection.isActive).length || 0,
    capturedAverage: average(capturedPrices),
    selections: competitorSet?.selections || []
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const body = await readPatchBody(request);
  if (!body) {
    return NextResponse.json({ ok: false, error: "Payload invalido." }, { status: 400 });
  }

  const access = await loadAccessibleRoot(context);
  if (!access.ok) return access.response;

  const selection = await prisma.productMlCompetitorSelection.findFirst({
    where: {
      id: body.selectionId,
      competitorSet: { rootProductReviewId: access.root.id }
    },
    select: { id: true }
  });
  if (!selection) {
    return NextResponse.json({ ok: false, error: "Concorrente nao encontrado." }, { status: 404 });
  }

  const updated = await prisma.productMlCompetitorSelection.update({
    where: { id: selection.id },
    data: { isActive: body.isActive }
  });

  return NextResponse.json({
    ok: true,
    rootProductId: access.root.id,
    selection: updated
  });
}

async function loadAccessibleRoot(context: RouteContext) {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 })
    };
  }

  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: { project: true }
  });
  if (!product || !product.project || !canAccessProject(user, product.project)) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 })
    };
  }

  try {
    const root = await resolvePricingRoot(product);
    if (!root.projectId || root.projectId !== product.projectId) throw new Error("invalid root");
    return { ok: true as const, root };
  } catch {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, error: "Produto pai da variacao nao encontrado." },
        { status: 404 }
      )
    };
  }
}

async function readPatchBody(request: Request) {
  try {
    const payload = await request.json() as Record<string, unknown>;
    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["selectionId", "isActive"]) ||
      typeof payload.selectionId !== "string" ||
      !payload.selectionId.trim() ||
      typeof payload.isActive !== "boolean"
    ) {
      return null;
    }
    return {
      selectionId: payload.selectionId.trim(),
      isActive: payload.isActive
    };
  } catch {
    return null;
  }
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function latestVersion(competitorSet: {
  updatedAt?: Date;
  selections: Array<{ updatedAt?: Date }>;
}) {
  const timestamps = [
    competitorSet.updatedAt?.getTime() || 0,
    ...competitorSet.selections.map((selection) => selection.updatedAt?.getTime() || 0)
  ];
  const latest = Math.max(...timestamps);
  return latest ? new Date(latest).toISOString() : null;
}
