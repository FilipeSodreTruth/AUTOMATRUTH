import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();

  const latest = await prisma.aiGeneration.findFirst({
    where: { productReviewId: id },
    orderBy: { createdAt: "desc" }
  });

  const aiGeneration = latest
    ? await prisma.aiGeneration.update({
        where: { id: latest.id },
        data: {
          titleSeo: payload.titulo_seo ?? payload.titleSeo ?? null,
          descriptionHtml: payload.descricao_html ?? payload.descriptionHtml ?? null,
          rawResponse: toJsonString(payload.rawResponse ?? payload),
          status: "ai_generated"
        }
      })
    : await prisma.aiGeneration.create({
        data: {
          productReviewId: id,
          titleSeo: payload.titulo_seo ?? payload.titleSeo ?? null,
          descriptionHtml: payload.descricao_html ?? payload.descriptionHtml ?? null,
          rawResponse: toJsonString(payload.rawResponse ?? payload),
          status: "ai_generated"
        }
      });

  await prisma.productReview.update({ where: { id }, data: { status: "ai_generated" } });
  await prisma.webhookLog.create({
    data: { productReviewId: id, type: "ai_result", direction: "inbound", payload: toJsonString(payload), status: "success" }
  });

  return NextResponse.json({ ok: true, aiGenerationId: aiGeneration.id });
}
