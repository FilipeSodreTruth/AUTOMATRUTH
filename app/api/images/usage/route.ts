import { NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Recebe o consumo da sessão imediatamente após cada `codex exec`, inclusive
// quando a imagem falha ou fica salva apenas localmente.
export async function POST(request: Request) {
  const url = new URL(request.url);
  const payload = await verifyToken(url.searchParams.get("token") || "");
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const productId = typeof body?.productId === "string" ? body.productId.trim() : "";
  const slot = typeof body?.slot === "string" ? body.slot.trim() : "";
  if (!productId || !slot) {
    return NextResponse.json({ ok: false, error: "Informe productId e slot." }, { status: 400 });
  }

  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, originalName: true, projectId: true, project: { select: { name: true } } },
  });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }

  const account = typeof body?.codexAccountEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.codexAccountEmail)
    ? body.codexAccountEmail.trim().toLowerCase()
    : null;
  const rl = body?.rateLimits;
  const windows = [rl?.primary, rl?.secondary].filter(
    (window: any) => Number.isFinite(window?.window_minutes) && window.window_minutes >= 10080,
  );
  const weeklyLimit = windows.sort((a: any, b: any) => a.window_minutes - b.window_minutes)[0] || null;
  const weeklyResetsAt = Number.isFinite(weeklyLimit?.resets_at)
    ? new Date(Number(weeklyLimit.resets_at) * 1000)
    : null;
  const tokenValue = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0
    ? Math.min(Math.round(v), 10_000_000)
    : null;
  const tokens = body?.tokens || {};

  if (rl?.primary || rl?.secondary) {
    const toDate = (sec: unknown) => typeof sec === "number" && Number.isFinite(sec) ? new Date(sec * 1000) : null;
    const snapshot = {
      planType: rl.plan_type ? String(rl.plan_type) : null,
      primaryPercent: Number.isFinite(rl.primary?.used_percent) ? rl.primary.used_percent : null,
      primaryWindowMin: Number.isFinite(rl.primary?.window_minutes) ? Math.round(rl.primary.window_minutes) : null,
      primaryResetsAt: toDate(rl.primary?.resets_at),
      secondaryPercent: Number.isFinite(rl.secondary?.used_percent) ? rl.secondary.used_percent : null,
      secondaryWindowMin: Number.isFinite(rl.secondary?.window_minutes) ? Math.round(rl.secondary.window_minutes) : null,
      secondaryResetsAt: toDate(rl.secondary?.resets_at),
    };
    await prisma.codexUsage.upsert({
      where: { id: account || payload.sub || "default" },
      create: { id: account || payload.sub || "default", ...snapshot },
      update: snapshot,
    });
  }

  await prisma.codexImageUsage.create({
    data: {
      operatorUserId: payload.sub || null,
      projectId: product.projectId,
      projectName: product.project?.name || null,
      productReviewId: product.id,
      productName: product.originalName,
      slot,
      generatedImage: body?.generatedImage === true,
      codexAccountEmail: account,
      tokensTotal: tokenValue(tokens.total),
      tokensInput: tokenValue(tokens.input),
      tokensOutput: tokenValue(tokens.output),
      weeklyUsedPercent: Number.isFinite(weeklyLimit?.used_percent)
        ? Math.min(Math.max(Number(weeklyLimit.used_percent), 0), 100)
        : null,
      weeklyWindowMin: Number.isFinite(weeklyLimit?.window_minutes) ? Math.round(weeklyLimit.window_minutes) : null,
      weeklyResetsAt,
    },
  });

  return NextResponse.json({ ok: true });
}
