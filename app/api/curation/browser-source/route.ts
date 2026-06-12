import { NextResponse } from "next/server";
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
  await prisma.mercadoLivreCandidate.deleteMany({ where: { productReviewId, sourceType: "extension" } });
  const candidate = await prisma.mercadoLivreCandidate.create({
    data: {
      productReviewId,
      sourceType: "extension",
      mlItemId: parseItemId(link),
      mlProductId: parseProductId(link),
      title: sourceTitle || null,
      permalink: link || null,
      imageUrl: thumbnail || null,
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

  return NextResponse.json({ ok: true, imported: 1, chars: fullDescription.length, status: "manual_source" });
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
