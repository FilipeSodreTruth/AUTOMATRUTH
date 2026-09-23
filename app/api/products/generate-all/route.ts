import { NextResponse } from "next/server";
import { buildProductCopyPrompt, generateCopyWithAi, observeProductPhotos } from "@/lib/ai-copy";
import { resolveCopyPhotoUrls } from "@/lib/candidate-media";
import { gateProjectMutation } from "@/lib/client-gate";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { findTitlePatternExamples } from "@/lib/title-pattern-reference";

export async function POST() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de gerar." }, { status: 400 });
  }

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;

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

    const photoUrls = resolveCopyPhotoUrls(product);
    const visualObservation = photoUrls.length ? await observeProductPhotos(product.originalName, photoUrls) : "";
    const fallbackPhotos = photoUrls.length && !visualObservation ? photoUrls : [];
    const titlePatternExamples = await findTitlePatternExamples(project.id, product.originalName, product.id).catch(() => []);
    const prompt = buildProductCopyPrompt(
      product,
      "Gerar titulo SEO e descricao HTML para exportacao Bling apos revisao humana em lote.",
      undefined,
      variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
      null,
      { visualObservation, hasPhotos: fallbackPhotos.length > 0, titlePatternExamples }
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
      const result = await generateCopyWithAi(prompt, fallbackPhotos);
      await prisma.aiGeneration.update({
        where: { id: aiGeneration.id },
        data: {
          titleSeo: result.titleSeo,
          descriptionHtml: result.descriptionHtml,
          rawResponse: result.rawResponse,
          specWarning: result.specWarning,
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

  // Variacoes dos pais que NAO clonam: geram a propria descricao herdando a
  // fonte do pai (so para pais que ja entraram acima = tem decisao confirmada).
  const inheritingParents = products.filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku);
  for (const parent of inheritingParents) {
    // Pai com "herdar descricao" ligado: as variacoes usam a descricao do pai no
    // export - nao geram copy propria (so precisam de foto). Pula a geracao.
    if (parent.shareParentDescription) continue;
    const childVariations = await prisma.productReview.findMany({
      where: { parentSku: parent.sku!, relationType: "variation", projectId: project.id },
      include: {
        decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        candidates: true,
        aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 }
      },
      orderBy: { createdAt: "asc" }
    });
    for (const variation of childVariations) {
      const existing = variation.aiGenerations[0];
      if (existing?.titleSeo && existing?.descriptionHtml && ["ai_generated", "ai_approved"].includes(existing.status)) {
        results.push({ productReviewId: variation.id, rowId: variation.rowId, skipped: true, reason: "Ja gerado" });
        continue;
      }
      // Foto da PROPRIA variacao primeiro (ela pode ter cor/modelo diferente do
      // pai) - so herda a fonte do pai quando a variacao nao tem foto nenhuma.
      const ownVariationPhotoUrls = resolveCopyPhotoUrls(variation);
      const variationPhotoUrls = ownVariationPhotoUrls.length
        ? ownVariationPhotoUrls
        : resolveCopyPhotoUrls(parent);
      const variationObservation = variationPhotoUrls.length ? await observeProductPhotos(variation.originalName, variationPhotoUrls) : "";
      const variationFallbackPhotos = variationPhotoUrls.length && !variationObservation ? variationPhotoUrls : [];
      const variationTitlePatternExamples = await findTitlePatternExamples(project.id, variation.originalName, variation.id).catch(() => []);
      const prompt = buildProductCopyPrompt(
        variation,
        "Gerar titulo SEO e descricao HTML da VARIACAO, herdando a fonte do produto pai.",
        undefined,
        [],
        parent,
        { visualObservation: variationObservation, hasPhotos: variationFallbackPhotos.length > 0, titlePatternExamples: variationTitlePatternExamples }
      );
      const aiGeneration = await prisma.aiGeneration.create({
        data: { productReviewId: variation.id, decisionId: parent.decisions[0]?.id || null, promptUsed: prompt, status: "ai_pending" }
      });
      await prisma.productReview.update({ where: { id: variation.id }, data: { status: "ai_pending" } });
      try {
        const result = await generateCopyWithAi(prompt, variationFallbackPhotos);
        await prisma.aiGeneration.update({
          where: { id: aiGeneration.id },
          data: { titleSeo: result.titleSeo, descriptionHtml: result.descriptionHtml, rawResponse: result.rawResponse, specWarning: result.specWarning, status: "ai_generated" }
        });
        await prisma.productReview.update({ where: { id: variation.id }, data: { status: "ai_generated" } });
        results.push({ productReviewId: variation.id, rowId: variation.rowId, ok: true });
      } catch (error) {
        await prisma.aiGeneration.update({
          where: { id: aiGeneration.id },
          data: { rawResponse: JSON.stringify({ error: error instanceof Error ? error.message : "Erro desconhecido" }), status: "ai_rejected" }
        });
        await prisma.productReview.update({ where: { id: variation.id }, data: { status: "ai_rejected" } });
        results.push({ productReviewId: variation.id, rowId: variation.rowId, ok: false, error: error instanceof Error ? error.message : "Erro desconhecido" });
      }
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
