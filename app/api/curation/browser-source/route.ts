import { NextResponse } from "next/server";
import { buildProductCopyPrompt, generateCopyWithAi } from "@/lib/ai-copy";
import { toHttps } from "@/lib/candidate-media";
import { fromJsonString, toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

// Recebe a descricao capturada pela extensao Chrome na pagina do anuncio
// e persiste no mesmo formato da fonte manual (manual-ml-description),
// para que a geracao de IA existente funcione sem mudanca.
export async function POST(request: Request) {
  const payload = await request.json();
  const productReviewId = String(payload.productReviewId ?? "");
  const description = String(payload.description ?? "").trim();
  const link = String(payload.link ?? "").trim();
  const sourceTitle = String(payload.title ?? "").trim();
  const thumbnail = String(payload.thumbnail ?? "").trim();
  const attributes = Array.isArray(payload.attributes) ? payload.attributes : [];
  const searchCandidates = Array.isArray(payload.searchCandidates) ? payload.searchCandidates.slice(0, 10) : [];
  const chosenPermalink = String(payload.chosenPermalink ?? "").trim();
  // Fotos do produto capturadas (todas, nao so a capa) - viram as fotos do
  // candidato, que a galeria/IA usam. http->https (mixed content).
  const images = (Array.isArray(payload.images) ? payload.images : [])
    .map((url: unknown) => toHttps(String(url ?? "")))
    .filter((url: string) => /^https?:\/\//i.test(url))
    .slice(0, 12);
  const pictureList = [...new Set([toHttps(thumbnail), ...images].filter(Boolean))];

  if (!productReviewId) {
    return NextResponse.json({ ok: false, error: "productReviewId obrigatorio." }, { status: 400 });
  }

  const fullDescription = appendAttributes(description, attributes);
  if (fullDescription.length < 40) {
    return NextResponse.json(
      { ok: false, error: "Descricao capturada muito curta para gerar texto." },
      { status: 422 }
    );
  }

  const product = await prisma.productReview.findUnique({
    where: { id: productReviewId },
    include: { webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 } }
  });
  if (!product) {
    return NextResponse.json({ ok: false, error: "Produto da curadoria nao encontrado." }, { status: 404 });
  }

  const latestResolved = fromJsonString<Record<string, unknown>>(product.webhookLogs[0]?.payload, {});
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const resolvedPayload = {
    ...latestResolved,
    row_id: product.rowId,
    dados_planilha: latestResolved.dados_planilha ?? sheet,
    descricao_do_link: fullDescription,
    descricao_do_link_origem: "extension",
    descricao_do_link_url: link,
    descricao_do_link_titulo: sourceTitle
  };

  await prisma.webhookLog.create({
    data: {
      productReviewId,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });

  // Promove o anuncio capturado a candidato vinculado, para o dashboard exibir
  // o titulo/foto/link da fonte real (e nao o candidato antigo da API).
  await prisma.mercadoLivreCandidate.deleteMany({
    where: { productReviewId, sourceType: { in: ["extension", "extension_search"] } }
  });
  const chosenCard = searchCandidates.find((card: any) => String(card?.permalink ?? "") === chosenPermalink);
  const candidate = await prisma.mercadoLivreCandidate.create({
    data: {
      productReviewId,
      sourceType: "extension",
      mlItemId: parseItemId(link) ?? stringOrNull(chosenCard?.id),
      mlProductId: parseProductId(link),
      title: sourceTitle || null,
      permalink: link || null,
      imageUrl: pictureList[0] || stringOrNull(chosenCard?.thumbnail),
      pictures: pictureList.length ? toJsonString(pictureList) : null,
      price: numberOrNull(chosenCard?.price),
      score: similarityToScore(chosenCard?.score),
      attributes: attributes.length
        ? toJsonString(
            attributes
              .map((attr: any) => ({ name: String(attr?.label ?? "").trim(), value_name: String(attr?.value ?? "").trim() }))
              .filter((attr: { name: string; value_name: string }) => attr.name && attr.value_name)
          )
        : null,
      rawData: toJsonString({ origem: "extension", link, title: sourceTitle })
    }
  });

  // Demais resultados da busca viram candidatos alternativos para a revisao manual.
  for (const card of searchCandidates) {
    const permalink = stringOrNull(card?.permalink);
    if (!permalink || permalink === chosenPermalink) continue;
    await prisma.mercadoLivreCandidate.create({
      data: {
        productReviewId,
        sourceType: "extension_search",
        mlItemId: stringOrNull(card?.id) ?? parseItemId(permalink),
        title: stringOrNull(card?.title),
        permalink,
        imageUrl: stringOrNull(card?.thumbnail),
        price: numberOrNull(card?.price),
        score: similarityToScore(card?.score),
        rawData: toJsonString({ origem: "extension_search", ...card })
      }
    });
  }

  await prisma.reviewDecision.create({
    data: {
      productReviewId,
      candidateId: candidate.id,
      decision: "manual_source",
      useTechnicalMl: "nao",
      useQuestionsMl: false,
      operatorNote: sourceTitle
        ? `Fonte capturada pela extensao: ${sourceTitle}`
        : "Fonte capturada pela extensao Chrome."
    }
  });

  await prisma.productReview.update({
    where: { id: productReviewId },
    data: { status: "manual_source" }
  });

  // Gera a descricao da IA na hora, a partir da fonte recem-capturada, para o
  // produto ja voltar pronto ao app (sem clicar em "Gerar descricao"). Falha
  // aqui nao invalida a captura: a fonte fica salva e da pra gerar manualmente.
  const generated = await generateCopyForProduct(productReviewId);

  return NextResponse.json({
    ok: true,
    imported: 1,
    chars: fullDescription.length,
    status: generated ? "ai_generated" : "manual_source",
    generated
  });
}

async function generateCopyForProduct(productReviewId: string) {
  try {
    const full = await prisma.productReview.findUnique({
      where: { id: productReviewId },
      include: {
        decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        candidates: true,
        aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
        webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
      }
    });
    if (!full) return false;

    const prompt = buildProductCopyPrompt(
      full as Parameters<typeof buildProductCopyPrompt>[0],
      "Gerar titulo SEO e descricao HTML a partir da fonte capturada pela extensao (site externo)."
    );
    const aiGeneration = await prisma.aiGeneration.create({
      data: {
        productReviewId,
        decisionId: full.decisions[0]?.id || null,
        promptUsed: prompt,
        status: "ai_pending"
      }
    });
    await prisma.productReview.update({ where: { id: productReviewId }, data: { status: "ai_pending" } });

    const result = await generateCopyWithAi(prompt);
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
    await prisma.productReview.update({ where: { id: productReviewId }, data: { status: "ai_generated" } });
    return true;
  } catch {
    // mantem manual_source; o usuario pode gerar a descricao manualmente no app
    return false;
  }
}

function stringOrNull(value: unknown) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text || null;
}

function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Similaridade da extensao (0..~1.3 com bonus de marca) -> escala 0-100 dos candidatos.
function similarityToScore(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed * 100)));
}

function parseItemId(link: string) {
  const match = String(link || "").match(/MLB-(\d{6,})/i);
  return match ? `MLB${match[1]}` : null;
}

function parseProductId(link: string) {
  const match = String(link || "").match(/\/p\/(MLB\d+)/i);
  return match ? match[1].toUpperCase() : null;
}

function appendAttributes(description: string, attributes: unknown[]) {
  const lines = attributes
    .map((attr: any) => {
      const label = String(attr?.label ?? "").trim();
      const value = String(attr?.value ?? "").trim();
      return label && value ? `${label}: ${value}` : "";
    })
    .filter(Boolean);
  if (!lines.length) return description;
  return [description, "Ficha tecnica:", ...lines].filter(Boolean).join("\n");
}
