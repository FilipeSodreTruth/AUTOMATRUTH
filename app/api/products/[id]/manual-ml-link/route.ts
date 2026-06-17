import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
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
  const mlPayload = await executeMlLookup(lookupRequest);
  const resolvedPayload = resolveMlLookupToImportPayload(row, mlPayload);
  const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
  // Erros = respostas do ML que vieram com status de falha (4xx/5xx).
  const mlErrors = Object.entries(mlPayload)
    .map(([key, value]) => [key, value] as [string, { ok?: boolean; status?: number; body?: unknown } | null])
    .filter(([, response]) => response && typeof response === "object" && "ok" in response && response.ok === false)
    .map(([key, response]) => ({ request: key, status: response?.status, body: response?.body }));

  if (!candidates.length) {
    await prisma.webhookLog.create({
      data: {
        productReviewId: id,
        type: "ml_lookup_manual_link",
        direction: "internal",
        payload: toJsonString(lookupRequest),
        response: toJsonString(mlPayload),
        status: mlErrors.length ? "error" : "success"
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
      direction: "internal",
      payload: toJsonString(lookupRequest),
      response: toJsonString(mlPayload),
      status: mlErrors.length ? "error" : "success"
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
