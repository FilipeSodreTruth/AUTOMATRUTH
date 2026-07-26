import { NextResponse } from "next/server";

import { verifyToken } from "@/lib/auth-token";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

type RefreshBody = {
  flowId: string;
  mlItemId: string;
  price: number | null;
  available: boolean;
  rawData: string | null;
};

export async function POST(request: Request, context: RouteContext) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const tokenPayload = await verifyToken(token);
  if (tokenPayload?.scope !== "extension_pricing_competitors") {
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
      select: { id: true, email: true, name: true, role: true, theme: true }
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
    !canAccessProject(user, product.project)
  ) {
    return NextResponse.json(
      { ok: false, error: "Sessao sem acesso ao produto informado." },
      { status: 403 }
    );
  }

  const selection = await prisma.productMlCompetitorSelection.findFirst({
    where: {
      mlItemId: body.mlItemId,
      isActive: true,
      competitorSet: { rootProductReviewId: product.id }
    },
    select: { id: true, competitorSetId: true }
  });
  if (!selection) {
    return NextResponse.json(
      { ok: false, error: "Concorrente ativo nao encontrado neste conjunto." },
      { status: 404 }
    );
  }

  const capturedAt = new Date();
  const updated = body.price !== null && body.price > 0;
  await Promise.all([
    prisma.productMlCompetitorSelection.update({
      where: { id: selection.id },
      data: {
        lastCapturedAt: capturedAt,
        lastCapturedPrice: updated ? body.price : null,
        lastCaptureStatus: updated ? "updated" : "unavailable",
        rawData: body.rawData
      }
    }),
    prisma.productMlCompetitorSet.update({
      where: { id: selection.competitorSetId },
      data: { lastRefreshedAt: capturedAt }
    })
  ]);

  return NextResponse.json({
    ok: true,
    rootProductId: product.id,
    mlItemId: body.mlItemId,
    status: updated ? "updated" : "unavailable"
  });
}

async function readBody(request: Request): Promise<RefreshBody | null> {
  try {
    const payload = await request.json() as Record<string, unknown>;
    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["flowId", "mlItemId", "price", "available", "rawData"]) ||
      typeof payload.flowId !== "string" ||
      !payload.flowId.trim() ||
      typeof payload.mlItemId !== "string" ||
      !/^MLB\d+$/.test(payload.mlItemId.toUpperCase()) ||
      typeof payload.available !== "boolean" ||
      !validPrice(payload.price)
    ) {
      return null;
    }

    return {
      flowId: payload.flowId.trim(),
      mlItemId: payload.mlItemId.toUpperCase(),
      price: typeof payload.price === "number" ? payload.price : null,
      available: payload.available,
      rawData: serializeRawData(payload.rawData)
    };
  } catch {
    return null;
  }
}

function validPrice(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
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
