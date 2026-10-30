import { NextResponse } from "next/server";
import {
  buildProductCopyPrompt,
  generateCopyWithAi,
  manualDescriptionSources,
  observeProductPhotos,
  variationPromptIncludesManualDescriptions
} from "@/lib/ai-copy";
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
    const inheritFrom = product.relationType === "variation" && product.parentSku
      ? await prisma.productReview.findFirst({
          where: {
            projectId: project.id,
            sku: product.parentSku,
            relationType: { not: "variation" }
          },
          include: {
            decisions: { orderBy: { createdAt: "desc" }, take: 1 },
            candidates: true,
            images: true,
            webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
          }
        })
      : null;
    const ownManualDescriptions = product.relationType === "variation" ? manualDescriptionSources(product) : [];
    if (
      inheritFrom && (inheritFrom.cloneParentData || inheritFrom.shareParentDescription) &&
      !ownManualDescriptions.length
    ) {
      results.push({
        productReviewId: product.id,
        rowId: product.rowId,
        skipped: true,
        reason: inheritFrom.cloneParentData ? "Clona dados do pai" : "Usa descricao do pai"
      });
      continue;
    }

    const existing = product.aiGenerations[0];
    const variationCopyHasInheritedContext = product.relationType !== "variation" || !inheritFrom ||
      variationPromptIncludesManualDescriptions(existing?.promptUsed, inheritFrom.originalName, ownManualDescriptions);
    if (
      existing?.titleSeo && existing?.descriptionHtml && ["ai_generated", "ai_approved"].includes(existing.status) &&
      variationCopyHasInheritedContext
    ) {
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
      inheritFrom,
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

  // Variacoes geram copy com a fonte do pai. Quando o pai clona ou compartilha
  // descricao, so geramos excecao para variacoes que tenham texto manual proprio.
  const inheritingParents = products.filter((p) => p.relationType === "parent" && p.sku);
  for (const parent of inheritingParents) {
    const childVariations = await prisma.productReview.findMany({
      where: { parentSku: parent.sku!, relationType: "variation", projectId: project.id },
      include: {
        decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        candidates: true,
        aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
        webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
      },
      orderBy: { createdAt: "asc" }
    });
    for (const variation of childVariations) {
      const manualDescriptions = manualDescriptionSources(variation);
      // Com "usar descricao do pai", ainda geramos copy propria quando o
      // operador enviou descricao manual para esta variacao: a copy combina as
      // informacoes comuns do pai com os detalhes especificos da variacao.
      if ((parent.cloneParentData || parent.shareParentDescription) && !manualDescriptions.length) {
        results.push({
          productReviewId: variation.id,
          rowId: variation.rowId,
          skipped: true,
          reason: parent.cloneParentData ? "Clona dados do pai" : "Usa descricao do pai"
        });
        continue;
      }
      const existing = variation.aiGenerations[0];
      const existingPrompt = existing?.promptUsed ?? "";
      const existingPromptHasParentAndManual = variationPromptIncludesManualDescriptions(
        existingPrompt,
        parent.originalName,
        manualDescriptions
      );
      if (
        existing?.titleSeo && existing?.descriptionHtml && ["ai_generated", "ai_approved"].includes(existing.status) &&
        (!manualDescriptions.length || existingPromptHasParentAndManual)
      ) {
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
          data: { titleSeo: result.titleSeo, descriptionHtml: result.descriptionHtml, rawResponse: result.rawResponse, status: "ai_generated" }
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
