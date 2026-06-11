import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { fromJsonString, toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const link = String(payload.link ?? "").trim();

  if (!isMercadoLivreLink(link)) {
    return NextResponse.json({ ok: false, error: "Cole um link valido do Mercado Livre." }, { status: 400 });
  }

  const product = await prisma.productReview.findUniqueOrThrow({ where: { id } });
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const row = {
    ...sheet,
    RowId: product.rowId,
    Codigo: product.sku ?? sheet.Codigo,
    Nome: product.originalName,
    GTIN: product.gtin ?? sheet.GTIN,
    Marca: product.brand ?? sheet.Marca,
    LinkAnuncio: link,
    product_link: link
  };

  const lookupRequest = buildMlLookupRequest(row);
  if (lookupRequest.input.extracted_universal_product_id && !lookupRequest.input.extracted_item_id) {
    return NextResponse.json(
      {
        ok: false,
        error: "Esse link e uma pagina universal do Mercado Livre sem ID de anuncio. Abra o anuncio/oferta e cole um link que tenha wid=MLB... para buscar descricao e dados do item.",
        linkParse: {
          extracted_universal_product_id: lookupRequest.input.extracted_universal_product_id,
          extracted_item_id: lookupRequest.input.extracted_item_id
        }
      },
      { status: 400 }
    );
  }
  const hasParsedLink = Boolean(
    lookupRequest.input.extracted_product_id ||
    lookupRequest.input.extracted_universal_product_id ||
    lookupRequest.input.extracted_item_id
  );
  if (hasParsedLink) {
    const requests = lookupRequest.requests as Record<string, unknown>;
    requests.categoryDiscovery = null;
    requests.productByGtin = null;
    requests.productByName = null;
  }
  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  const mlLookupUrl = setting.mlLookupWebhookUrl || process.env.N8N_WEBHOOK_ML_LOOKUP_URL;

  if (!mlLookupUrl) {
    return NextResponse.json({ ok: false, error: "N8N_WEBHOOK_ML_LOOKUP_URL nao configurado", expectedWebhookPayload: lookupRequest }, { status: 400 });
  }

  const mlResponse = await fetch(mlLookupUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(lookupRequest)
  });
  const mlPayload = safeJson(await mlResponse.text());
  const resolvedPayload = resolveMlLookupToImportPayload(row, mlPayload);
  const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
  const mlErrors = Array.isArray(mlPayload?.errors) ? mlPayload.errors : [];

  if (!candidates.length) {
    await prisma.webhookLog.create({
      data: {
        productReviewId: id,
        type: "ml_lookup_manual_link",
        url: mlLookupUrl,
        direction: "outbound",
        payload: toJsonString(lookupRequest),
        response: toJsonString(mlPayload),
        status: mlResponse.ok && !mlErrors.length ? "success" : "error",
        statusCode: mlResponse.status
      }
    });

    await prisma.webhookLog.create({
      data: {
        productReviewId: id,
        type: "curation_resolved",
        direction: "internal",
        payload: toJsonString(resolvedPayload),
        status: "success"
      }
    });

    return NextResponse.json(
      {
        ok: false,
        error: mlErrors.length ? "Mercado Livre retornou erro para esse link." : "Nenhum candidato encontrado para esse link.",
        candidates: 0,
        linkParse: resolvedPayload.link_parse,
        mlErrors
      },
      { status: 422 }
    );
  }

  const updated = await prisma.productReview.update({
    where: { id },
    data: {
      ...productData,
      rowId: product.rowId,
      candidates: { deleteMany: {}, create: candidates }
    },
    include: { candidates: true }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: id,
      type: "ml_lookup_manual_link",
      url: mlLookupUrl,
      direction: "outbound",
      payload: toJsonString(lookupRequest),
      response: toJsonString(mlPayload),
      status: mlResponse.ok ? "success" : "error",
      statusCode: mlResponse.status
    }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: id,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });

  return NextResponse.json({
    ok: true,
    candidates: updated.candidates.length,
    score: updated.scoreChosen,
    confidence: updated.confidenceLevel,
    linkParse: resolvedPayload.link_parse
  });
}

function isMercadoLivreLink(link: string) {
  try {
    const url = new URL(link);
    return /(^|\.)mercadolivre\.com\.br$/i.test(url.hostname) || /(^|\.)mercadolibre\.com$/i.test(url.hostname);
  } catch {
    return false;
  }
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
