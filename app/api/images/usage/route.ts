import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { recordCodexRobotUsage } from "@/lib/codex-robot-usage";

export const dynamic = "force-dynamic";

// Recebe a leitura do Codex ao fim de cada tentativa, inclusive quando a
// geracao consumiu cota mas nao produziu um arquivo para upload.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Corpo JSON invalido." }, { status: 400 });
  }
  const hasRateLimits = body?.rateLimits && typeof body.rateLimits === "object";
  const hasTokens = body?.tokens && typeof body.tokens === "object";
  if (!hasRateLimits && !hasTokens) {
    return NextResponse.json({ ok: false, error: "Leitura de uso ausente." }, { status: 400 });
  }

  const productReviewId = String(body.productReviewId || "").trim() || null;
  if (productReviewId) {
    const product = await prisma.productReview.findUnique({ where: { id: productReviewId }, select: { projectId: true } });
    if (product?.projectId !== payload.projectId) {
      return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
    }
  }
  const rawEmail = String(body.codexAccountEmail || "").trim().toLowerCase();
  const codexAccountEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;

  await recordCodexRobotUsage({
    operatorId: payload.sub || null,
    projectId: payload.projectId,
    productReviewId,
    slot: String(body.slot || "").trim() || null,
    codexAccountEmail,
    tokens: body.tokens && typeof body.tokens === "object" ? body.tokens : null,
    rateLimits: hasRateLimits ? body.rateLimits : null,
  });
  return NextResponse.json({ ok: true });
}
