import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSetting, sendWebhook } from "@/lib/webhooks";

const statusByDecision: Record<string, string> = {
  confirmed: "confirmed",
  visual_reference: "visual_reference",
  partial_reference: "partial_reference",
  ignored: "ignored_ml",
  rejected: "ignored_ml"
};

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();

  const product = await prisma.productReview.findUniqueOrThrow({ where: { id } });
  const decision = await prisma.reviewDecision.create({
    data: {
      productReviewId: id,
      candidateId: payload.candidateId || null,
      decision: payload.decision,
      useTechnicalMl: payload.useTechnicalMl ?? "nao",
      useQuestionsMl: Boolean(payload.useQuestionsMl),
      operatorNote: payload.operatorNote || null
    }
  });

  const nextStatus = statusByDecision[payload.decision] ?? "reviewing";
  await prisma.productReview.update({ where: { id }, data: { status: nextStatus } });

  const setting = await getSetting();
  const outboundPayload = {
    ...payload,
    productReviewId: id,
    rowId: product.rowId,
    decisionId: decision.id
  };
  const webhook = await sendWebhook({
    type: "decision",
    productReviewId: id,
    envUrl: process.env.N8N_WEBHOOK_DECISION_URL,
    settingUrl: setting.decisionWebhookUrl,
    payload: outboundPayload
  });

  const nextProduct = await prisma.productReview.findFirst({
    where: { status: "pending_review", id: { not: id } },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });

  return NextResponse.json({ ok: true, decisionId: decision.id, status: nextStatus, nextProductId: nextProduct?.id ?? null, webhook });
}
