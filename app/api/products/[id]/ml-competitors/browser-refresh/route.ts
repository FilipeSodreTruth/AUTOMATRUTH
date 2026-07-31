import { NextResponse } from "next/server";

import { verifyToken } from "@/lib/auth-token";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

type RefreshBody = {
  flowId: string;
  mlItemId: string;
  price: number | null;
  available: boolean;
  captureStatus: CaptureStatus;
  rawData: string | null;
};

type CaptureStatus = "updated" | "unavailable" | "identity_mismatch" | "capture_failed";

export async function POST(request: Request, context: RouteContext) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const tokenPayload = await verifyToken(token);
  if (
    tokenPayload?.scope !== "extension_pricing_competitors" ||
    tokenPayload.competitorMode !== "refresh"
  ) {
    return NextResponse.json(
      { ok: false, error: "Token da extensao invalido ou expirado." },
      { status: 401 }
    );
  }

  const body = await readBody(request);
  if (!body) {
    return NextResponse.json({ ok: false, error: "Payload invalido." }, { status: 400 });
  }

  const { id } = await context.params;
  if (
    !tokenPayload.sub ||
    !tokenPayload.projectId ||
    !tokenPayload.productReviewId ||
    !tokenPayload.flowId ||
    tokenPayload.productReviewId !== id ||
    tokenPayload.flowId !== body.flowId
  ) {
    return NextResponse.json(
      { ok: false, error: "Sessao da extensao nao corresponde ao fluxo." },
      { status: 403 }
    );
  }

  const [product, user] = await Promise.all([
    prisma.productReview.findUnique({
      where: { id },
      include: { project: true }
    }),
    prisma.user.findUnique({
      where: { id: tokenPayload.sub },
      select: { id: true, email: true, name: true, role: true, theme: true, clientAccountId: true }
    })
  ]);
  if (
    !product ||
    !product.project ||
    !user ||
    product.projectId !== tokenPayload.projectId ||
    product.project.id !== tokenPayload.projectId ||
    product.relationType === "variation" ||
    user.id !== tokenPayload.sub ||
    !(await ensureProjectAccess(user, product.project))
  ) {
    return NextResponse.json(
      { ok: false, error: "Sessao sem acesso ao produto informado." },
      { status: 403 }
    );
  }

  const capturedAt = new Date();
  const refreshResult = await prisma.$transaction(async (tx) => {
    const selection = await tx.productMlCompetitorSelection.findFirst({
      where: {
        mlItemId: body.mlItemId,
        refreshFlowId: body.flowId,
        competitorSet: {
          rootProductReviewId: product.id,
          refreshFlowId: body.flowId
        }
      },
      select: {
        id: true,
        competitorSetId: true,
        lastRefreshFlowId: true,
        competitorSet: {
          select: {
            id: true,
            refreshFlowId: true,
            refreshExpectedCount: true,
            refreshCompletedCount: true
          }
        }
      }
    });
    if (!selection) return null;

    const selectionData = {
      lastCapturedAt: capturedAt,
      lastCaptureStatus: body.captureStatus,
      lastRefreshFlowId: body.flowId,
      rawData: body.rawData,
      ...(preservesExistingPrice(body.captureStatus)
        ? {}
        : { lastCapturedPrice: body.captureStatus === "updated" ? body.price : null })
    };
    const applied = await tx.productMlCompetitorSelection.updateMany({
      where: {
        id: selection.id,
        refreshFlowId: body.flowId,
        OR: [
          { lastRefreshFlowId: null },
          { lastRefreshFlowId: { not: body.flowId } }
        ]
      },
      data: selectionData
    });

    if (!applied.count) {
      return {
        completed: selection.competitorSet.refreshCompletedCount >= selection.competitorSet.refreshExpectedCount
      };
    }

    const progress = await tx.productMlCompetitorSet.update({
      where: { id: selection.competitorSetId, refreshFlowId: body.flowId },
      data: { refreshCompletedCount: { increment: 1 } }
    });
    const completed = (
      progress.refreshExpectedCount > 0 &&
      progress.refreshCompletedCount >= progress.refreshExpectedCount
    );
    if (!completed) return { completed: false };

    const eligibleCount = await tx.productMlCompetitorSelection.count({
      where: {
        competitorSetId: selection.competitorSetId,
        isActive: true,
        lastCapturedPrice: { gt: 0 },
        lastCaptureStatus: "updated",
        lastRefreshFlowId: body.flowId
      }
    });
    await tx.productMlCompetitorSet.update({
      where: { id: selection.competitorSetId, refreshFlowId: body.flowId },
      data: {
        status: eligibleCount > 0 ? "active" : "stale",
        lastRefreshedAt: capturedAt
      }
    });
    return { completed: true };
  });

  if (!refreshResult) {
    return NextResponse.json(
      { ok: false, error: "Concorrente nao pertence ao refresh ativo deste conjunto." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    rootProductId: product.id,
    mlItemId: body.mlItemId,
    status: body.captureStatus,
    completed: refreshResult.completed
  });
}

async function readBody(request: Request): Promise<RefreshBody | null> {
  try {
    const payload = await request.json() as Record<string, unknown>;
    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["flowId", "mlItemId", "price", "available", "captureStatus", "rawData"]) ||
      typeof payload.flowId !== "string" ||
      !payload.flowId.trim() ||
      typeof payload.mlItemId !== "string" ||
      !/^MLB\d+$/.test(payload.mlItemId.toUpperCase()) ||
      typeof payload.available !== "boolean" ||
      !validPrice(payload.price) ||
      !isCaptureStatus(payload.captureStatus) ||
      !validCaptureResult(payload.captureStatus, payload.available, payload.price)
    ) {
      return null;
    }

    return {
      flowId: payload.flowId.trim(),
      mlItemId: payload.mlItemId.toUpperCase(),
      price: typeof payload.price === "number" ? payload.price : null,
      available: payload.available,
      captureStatus: payload.captureStatus,
      rawData: serializeRawData(payload.rawData)
    };
  } catch {
    return null;
  }
}

function validPrice(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isCaptureStatus(value: unknown): value is CaptureStatus {
  return (
    value === "updated" ||
    value === "unavailable" ||
    value === "identity_mismatch" ||
    value === "capture_failed"
  );
}

function validCaptureResult(status: CaptureStatus, available: boolean, price: number | null) {
  if (status === "updated") return available && typeof price === "number" && price > 0;
  return !available && price === null;
}

function preservesExistingPrice(status: CaptureStatus) {
  return status === "capture_failed" || status === "identity_mismatch";
}

function serializeRawData(value: unknown) {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  const expected = [...keys].sort();
  const actual = Object.keys(value).sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
