import { NextResponse } from "next/server";
import { buildProductCopyPrompt, generateCopyWithAi, observeProductPhotos } from "@/lib/ai-copy";
import { pickDecisionCandidate, resolveAiReferenceUrls } from "@/lib/candidate-media";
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
  // Se for um produto pai, carrega as variacoes para a descricao cita-las.
  const variations =
    product.relationType === "variation" || !product.sku
      ? []
      : await prisma.productReview.findMany({
          where: {
            parentSku: product.sku,
            relationType: "variation",
            ...(product.projectId ? { projectId: product.projectId } : {})
          },
          select: { sku: true, originalName: true },
          orderBy: { createdAt: "asc" }
        });

  // Se for uma VARIACAO, herda a fonte do PAI (anuncio/decisao/descricao).
  const inheritFrom =
    product.relationType === "variation" && product.parentSku
      ? await prisma.productReview.findFirst({
          where: { sku: product.parentSku, relationType: { not: "variation" }, ...(product.projectId ? { projectId: product.projectId } : {}) },
          include: {
            decisions: { orderBy: { createdAt: "desc" }, take: 1 },
            candidates: true,
            webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
          }
        })
      : null;

  // Fotos reais do produto pra IA "ver" o que e (anuncio vinculado, foto manual
  // ou fotos proprias). Para variacao, herda a fonte do pai.
  const photoSource = inheritFrom ?? product;
  const photoUrls = resolveAiReferenceUrls({
    aiReferenceSource: product.aiReferenceSource,
    aiReferenceImages: product.aiReferenceImages,
    referencePhotoUrls: photoSource.referencePhotoUrls,
    manualPhotoUrl: photoSource.manualPhotoUrl,
    candidate: pickDecisionCandidate(photoSource)
  });
  // Passo 1 (visao): "olha" a foto antes de escrever (best-effort).
  const visualObservation = photoUrls.length ? await observeProductPhotos(product.originalName, photoUrls) : "";
  // Se ha foto mas a visao falhou (vazio), NAO escreve as cegas: manda a imagem
  // direto pro copy (modo multimodal antigo) - melhor que inventar do nome.
  const fallbackPhotos = photoUrls.length && !visualObservation ? photoUrls : [];

  // Rastro pra diagnostico: a visao rodou? o que ela viu? (nao derruba a geracao)
  await prisma.webhookLog.create({
    data: {
      productReviewId: id,
      type: "vision_observation",
      direction: "internal",
      payload: JSON.stringify({ photos: photoUrls.length, ran: Boolean(visualObservation), usedImageFallback: fallbackPhotos.length > 0, observation: visualObservation || null }),
      status: visualObservation ? "success" : photoUrls.length ? "failed" : "skipped"
    }
  }).catch(() => {});

  const prompt = buildProductCopyPrompt(
    product,
    payload.operatorInstruction,
    {
      titleSeo: payload.currentTitleSeo,
      descriptionHtml: payload.currentDescriptionHtml
    },
    variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
    inheritFrom,
    { visualObservation, hasPhotos: fallbackPhotos.length > 0 }
  );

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
    const result = await generateCopyWithAi(prompt, fallbackPhotos);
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
