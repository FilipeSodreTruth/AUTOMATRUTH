import { NextResponse } from "next/server";
import { buildProductCopyPrompt, FINAL_MANUAL_DESCRIPTION_MARKER, generateCopyWithAi, isFinalManualDescription, instrucaoFixaTamanho, numerosSemFonte, observeProductPhotos } from "@/lib/ai-copy";
import { resolveCopyPhotoUrls } from "@/lib/candidate-media";
import { prisma } from "@/lib/prisma";
import { findTitlePatternExamples } from "@/lib/title-pattern-reference";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  // Uma aba antiga ainda pode pedir prévia. Não transforme esse pedido em
  // geração persistida sem que o operador atualize a página.
  if (payload.previewOnly === true) {
    return NextResponse.json({ ok: false, error: "A prévia local foi removida. Atualize a página para gerar o texto normalmente." }, { status: 410 });
  }
  const product = await prisma.productReview.findUniqueOrThrow({
    where: { id },
    include: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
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
  // ou fotos proprias). Para variacao, prioriza a foto DELA MESMA (pode ser cor/
  // modelo diferente do pai) - so herda a fonte do pai quando ela nao tem foto.
  const ownPhotoUrls = resolveCopyPhotoUrls(product);
  const photoUrls = ownPhotoUrls.length
    ? ownPhotoUrls
    : inheritFrom
      ? resolveCopyPhotoUrls(inheritFrom)
      : [];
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

  // Escopo do ajuste: "title" muda so o titulo, "description" so a descricao,
  // "all" (padrao) os dois. A IA ainda gera os dois, mas so persistimos o pedido.
  const scope = payload.scope === "title" || payload.scope === "description" ? payload.scope : "all";
  const scopeHint =
    scope === "title"
      ? "AJUSTE APENAS O TITULO SEO. Mantenha a descricao exatamente como esta (nao a altere)."
      : scope === "description"
        ? "AJUSTE APENAS A DESCRICAO. Mantenha o titulo SEO exatamente como esta (nao o altere)."
        : "";
  const instruction = [scopeHint, payload.operatorInstruction].filter(Boolean).join(" ") || undefined;

  const titlePatternExamples = await findTitlePatternExamples(product.projectId, product.originalName, product.id).catch(() => []);

  const prompt = buildProductCopyPrompt(
    product,
    instruction,
    {
      titleSeo: payload.currentTitleSeo,
      descriptionHtml: payload.currentDescriptionHtml
    },
    variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
    inheritFrom,
    { visualObservation, hasPhotos: fallbackPhotos.length > 0, titlePatternExamples }
  );

  const aiGeneration = await prisma.aiGeneration.create({
    data: {
      productReviewId: id,
      decisionId: payload.decisionId || product.decisions[0]?.id || null,
      operatorInstruction: payload.operatorInstruction || null,
      promptUsed: scope === "title" && isFinalManualDescription(product.aiGenerations[0]?.promptUsed)
        ? FINAL_MANUAL_DESCRIPTION_MARKER + prompt
        : prompt,
      status: "ai_pending"
    }
  });
  await prisma.productReview.update({ where: { id }, data: { status: "ai_pending" } });

  try {
    // Operador que pediu tamanho explicito desliga a trava de titulo minimo.
    const result = await generateCopyWithAi(prompt, fallbackPhotos, { minTitle: instrucaoFixaTamanho(payload.operatorInstruction) ? 0 : undefined });
    // So persiste o campo do escopo; o outro fica como estava no editor (preservado).
    const keptTitle = typeof payload.currentTitleSeo === "string" ? payload.currentTitleSeo : "";
    const keptDesc = typeof payload.currentDescriptionHtml === "string" ? payload.currentDescriptionHtml : "";
    const finalTitle = scope === "description" && keptTitle ? keptTitle : result.titleSeo;
    const finalDesc = scope === "title" && keptDesc ? keptDesc : result.descriptionHtml;
    // Aviso sobre a descricao que FICA, nao a que o modelo gerou: no ajuste "so
    // titulo" a descricao do editor e preservada.
    const semFonte = numerosSemFonte(finalDesc, prompt);
    const specWarning = semFonte.length ? `A descrição cita ${semFonte.join(", ")}, que não está nos dados do produto.` : null;
    const updated = await prisma.aiGeneration.update({
      where: { id: aiGeneration.id },
      data: {
        titleSeo: finalTitle,
        descriptionHtml: finalDesc,
        rawResponse: result.rawResponse,
        specWarning,
        status: "ai_generated"
      }
    });
    await prisma.productReview.update({ where: { id }, data: { status: "ai_generated" } });
    return NextResponse.json({
      ok: true,
      aiGenerationId: updated.id,
      status: "ai_generated",
      titleSeo: updated.titleSeo,
      descriptionHtml: updated.descriptionHtml,
      specWarning: updated.specWarning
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
