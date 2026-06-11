import { NextResponse } from "next/server";
import { buildProductCopyPrompt, generateCopyWithAi } from "@/lib/ai-copy";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const product = await prisma.productReview.findUniqueOrThrow({
    where: { id },
    include: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
    }
  });
  const prompt = buildProductCopyPrompt(product, payload.operatorInstruction, {
    titleSeo: payload.currentTitleSeo,
    descriptionHtml: payload.currentDescriptionHtml
  });

  const aiGeneration = await prisma.aiGeneration.create({
    data: {
      productReviewId: id,
      decisionId: payload.decisionId || product.decisions[0]?.id || null,
      operatorInstruction: payload.operatorInstruction || null,
      promptUsed: prompt,
      status: "ai_pending"
    }
  });
  await prisma.productReview.update({ where: { id }, data: { status: "ai_pending" } });

  try {
    const result = await generateCopyWithAi(prompt);
    const updated = await prisma.aiGeneration.update({
      where: { id: aiGeneration.id },
      data: {
        titleSeo: result.titleSeo,
        descriptionHtml: result.descriptionHtml,
        rawResponse: result.rawResponse,
        status: "ai_generated"
      }
    });
    await prisma.productReview.update({ where: { id }, data: { status: "ai_generated" } });
    return NextResponse.json({
      ok: true,
      aiGenerationId: updated.id,
      status: "ai_generated",
      titleSeo: updated.titleSeo,
      descriptionHtml: updated.descriptionHtml
    });
  } catch (error) {
    await prisma.aiGeneration.update({
      where: { id: aiGeneration.id },
      data: {
        rawResponse: JSON.stringify({ error: error instanceof Error ? error.message : "Erro desconhecido" }),
        status: "ai_rejected"
      }
    });
    await prisma.productReview.update({ where: { id }, data: { status: "ai_rejected" } });
    return NextResponse.json(
      { ok: false, aiGenerationId: aiGeneration.id, error: error instanceof Error ? error.message : "Erro desconhecido" },
      { status: 500 }
    );
  }
}
