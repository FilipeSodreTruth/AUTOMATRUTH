import { NextResponse } from "next/server";
import { buildProductCopyPrompt, generateCopyWithAi } from "@/lib/ai-copy";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export async function POST() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de gerar." }, { status: 400 });
  }

  const products = await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      decisions: {
        some: {
          decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] }
        }
      }
    },
    include: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
    },
    orderBy: { createdAt: "asc" }
  });

  const results = [];

  for (const product of products) {
    const existing = product.aiGenerations[0];
    if (existing?.titleSeo && existing?.descriptionHtml && ["ai_generated", "ai_approved"].includes(existing.status)) {
      results.push({ productReviewId: product.id, rowId: product.rowId, skipped: true, reason: "Ja gerado" });
      continue;
    }

    // Variacoes do pai (se houver) para a descricao citar as opcoes.
    const variations =
      product.relationType === "variation" || !product.sku
        ? []
        : await prisma.productReview.findMany({
            where: { parentSku: product.sku, relationType: "variation", projectId: project.id },
            select: { sku: true, originalName: true },
            orderBy: { createdAt: "asc" }
          });

    const prompt = buildProductCopyPrompt(
      product,
      "Gerar titulo SEO e descricao HTML para exportacao Bling apos revisao humana em lote.",
      undefined,
      variations.map((variation) => ({ sku: variation.sku, name: variation.originalName }))
    );
    const aiGeneration = await prisma.aiGeneration.create({
      data: {
        productReviewId: product.id,
        decisionId: product.decisions[0]?.id || null,
        promptUsed: prompt,
        status: "ai_pending"
      }
    });
    await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_pending" } });

    try {
      const result = await generateCopyWithAi(prompt);
      await prisma.aiGeneration.update({
        where: { id: aiGeneration.id },
        data: {
          titleSeo: result.titleSeo,
          descriptionHtml: result.descriptionHtml,
          rawResponse: result.rawResponse,
          status: "ai_generated"
        }
      });
      await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_generated" } });
      results.push({ productReviewId: product.id, rowId: product.rowId, ok: true });
    } catch (error) {
      await prisma.aiGeneration.update({
        where: { id: aiGeneration.id },
        data: {
          rawResponse: JSON.stringify({ error: error instanceof Error ? error.message : "Erro desconhecido" }),
          status: "ai_rejected"
        }
      });
      await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_rejected" } });
      results.push({ productReviewId: product.id, rowId: product.rowId, ok: false, error: error instanceof Error ? error.message : "Erro desconhecido" });
    }
  }

  return NextResponse.json({
    ok: true,
    total: products.length,
    generated: results.filter((item) => item.ok).length,
    skipped: results.filter((item) => item.skipped).length,
    failed: results.filter((item) => item.ok === false).length,
    results
  });
}
