import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "@/lib/prohibited-products";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de importar." }, { status: 400 });
  }

  const payload = await request.json();
  const row = payload.row ?? payload.dados_planilha ?? payload;
  const normalized = normalizeSpreadsheetRow(row);

  // Produto proibido em marketplace: importa para registro, mas com status
  // "prohibited" e sem lookup no ML - fica fora do fluxo de curadoria.
  const prohibitedMatches = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
  if (prohibitedMatches.length) {
    const marketplaces = prohibitedMarketplacesOf(prohibitedMatches).join(",");
    const reason = prohibitedMatches
      .map((match) => `${match.category}: "${match.term}"`)
      .filter((value, index, list) => list.indexOf(value) === index)
      .join("; ");
    const resolvedPayload = resolveMlLookupToImportPayload(row, {});
    const { productData } = buildPersistenceFromResolvedPayload(resolvedPayload);

    const product = await prisma.productReview.upsert({
      where: { rowId: productData.rowId },
      create: { ...productData, project: { connect: { id: project.id } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason },
      update: { ...productData, project: { connect: { id: project.id } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason, candidates: { deleteMany: {} } }
    });

    await prisma.webhookLog.create({
      data: {
        productReviewId: product.id,
        type: "ml_lookup_skipped",
        direction: "internal",
        payload: toJsonString({ reason: "prohibited", marketplaces, matches: prohibitedMatches, row: normalized }),
        status: "success"
      }
    });

    return NextResponse.json({
      ok: true,
      prohibited: true,
      prohibitedMarketplaces: marketplaces,
      prohibitedReason: reason,
      skippedMlLookup: true,
      skipReason: "prohibited",
      productReviewId: product.id,
      rowId: product.rowId,
      candidates: 0,
      score: null,
      confidence: null,
      linkParse: resolvedPayload.link_parse,
      linkDetected: false
    });
  }

  if (normalized.RelationType === "variation") {
    const resolvedPayload = resolveMlLookupToImportPayload(row, {});
    const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);

    const product = await prisma.productReview.upsert({
      where: { rowId: productData.rowId },
      create: { ...productData, project: { connect: { id: project.id } }, candidates: { create: candidates } },
      update: { ...productData, project: { connect: { id: project.id } }, candidates: { deleteMany: {}, create: candidates } },
      include: { candidates: true }
    });

    await prisma.webhookLog.create({
      data: {
        productReviewId: product.id,
        type: "ml_lookup_skipped",
        direction: "internal",
        payload: toJsonString({ reason: "variation", row: normalized }),
        status: "success"
      }
    });

    await prisma.webhookLog.create({
      data: {
        productReviewId: product.id,
        type: "curation_resolved",
        direction: "internal",
        payload: toJsonString(resolvedPayload),
        status: "success"
      }
    });

    return NextResponse.json({
      ok: true,
      skippedMlLookup: true,
      skipReason: "variation",
      productReviewId: product.id,
      rowId: product.rowId,
      candidates: 0,
      score: null,
      confidence: product.confidenceLevel,
      linkParse: resolvedPayload.link_parse,
      linkDetected: false
    });
  }

  const lookupRequest = buildMlLookupRequest(row);
  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  const mlLookupUrl = setting.mlLookupWebhookUrl || process.env.N8N_WEBHOOK_ML_LOOKUP_URL;

  if (!mlLookupUrl) {
    return NextResponse.json(
      {
        ok: false,
        error: "N8N_WEBHOOK_ML_LOOKUP_URL nao configurado",
        expectedWebhookPayload: lookupRequest
      },
      { status: 400 }
    );
  }

  const mlResponse = await fetch(mlLookupUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(lookupRequest)
  });
  const mlText = await mlResponse.text();
  const mlPayload = safeJson(mlText);

  const resolvedPayload = resolveMlLookupToImportPayload(row, mlPayload);
  const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);

  const product = await prisma.productReview.upsert({
    where: { rowId: productData.rowId },
    create: { ...productData, project: { connect: { id: project.id } }, candidates: { create: candidates } },
    update: { ...productData, project: { connect: { id: project.id } }, candidates: { deleteMany: {}, create: candidates } },
    include: { candidates: true }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id,
      type: "ml_lookup",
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
      productReviewId: product.id,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });

  return NextResponse.json({
    ok: true,
    productReviewId: product.id,
    rowId: product.rowId,
    candidates: product.candidates.length,
    score: product.scoreChosen,
    confidence: product.confidenceLevel,
    linkParse: resolvedPayload.link_parse,
    linkDetected: Boolean(resolvedPayload.link_parse?.extracted_product_id || resolvedPayload.link_parse?.extracted_universal_product_id || resolvedPayload.link_parse?.extracted_item_id)
  });
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
