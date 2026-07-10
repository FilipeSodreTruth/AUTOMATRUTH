import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { getSetting, sendWebhook } from "@/lib/webhooks";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const setting = await getSetting();
  const product = await prisma.productReview.findUniqueOrThrow({ where: { id }, include: { project: { select: { erp: true } } } });
  const latestAi = await prisma.aiGeneration.findFirst({ where: { productReviewId: id }, orderBy: { createdAt: "desc" } });
  const target = payload.target || product.project?.erp || "bling";

  const exportStatus = await prisma.exportStatus.create({
    data: { productReviewId: id, aiGenerationId: latestAi?.id, target, status: "pending", response: toJsonString(payload) }
  });

  const webhook = await sendWebhook({
    type: "export",
    productReviewId: id,
    envUrl: process.env.N8N_WEBHOOK_EXPORT_URL,
    settingUrl: setting.exportWebhookUrl,
    payload: { ...payload, productReviewId: id, rowId: product.rowId, exportStatusId: exportStatus.id, target }
  });

  const status = webhook && "ok" in webhook && webhook.ok === false ? "export_error" : "ready_to_export";
  await prisma.productReview.update({ where: { id }, data: { status } });
  await prisma.exportStatus.update({
    where: { id: exportStatus.id },
    data: { status: status === "export_error" ? "error" : "sent", response: toJsonString(webhook) }
  });

  return NextResponse.json({ ok: true, exportStatusId: exportStatus.id, status, webhook });
}
