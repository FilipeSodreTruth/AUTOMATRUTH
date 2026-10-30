import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "@/lib/prohibited-products";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { AI_SPREADSHEET_NUMERIC_COLUMNS } from "@/lib/ai-spreadsheet-contract";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de importar." }, { status: 400 });
  }

  const payload = await request.json();
  if (payload.projectId !== undefined && payload.projectId !== project.id) {
    return NextResponse.json({ ok: false, error: "O projeto selecionado mudou. Atualize a página antes de importar." }, { status: 409 });
  }
  const row = { ...(payload.row ?? payload.dados_planilha ?? payload) };
  // A IA retorna decimais com ponto. O importador legado interpreta três
  // casas com ponto como milhar; vírgula mantém a precisão sem ambiguidade.
  if (payload.numericFormat === "decimal") {
    for (const column of AI_SPREADSHEET_NUMERIC_COLUMNS) {
      if (typeof row[column] === "string" && /^\d+\.\d+$/.test(row[column].trim())) row[column] = row[column].trim().replace(".", ",");
    }
  }
  const options = { preserveSkus: payload.preserveSkus === true, decimalNumbers: payload.numericFormat === "decimal" };
  const normalized = normalizeSpreadsheetRow(row, undefined, options);

  // Produto proibido em marketplace: importa para registro, mas com status
  // "prohibited" e sem lookup no ML - fica fora do fluxo de curadoria.
  const prohibitedMatches = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
  if (prohibitedMatches.length) {
    const marketplaces = prohibitedMarketplacesOf(prohibitedMatches).join(",");
    const reason = prohibitedMatches
      .map((match) => `${match.category}: "${match.term}"`)
      .filter((value, index, list) => list.indexOf(value) === index)
      .join("; ");
    const resolvedPayload = resolveMlLookupToImportPayload(row, {}, options);
    const { productData } = buildPersistenceFromResolvedPayload(resolvedPayload);

    const product = await prisma.productReview.upsert({
      where: { projectId_rowId: { projectId: project.id, rowId: productData.rowId } },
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
    const resolvedPayload = resolveMlLookupToImportPayload(row, {}, options);
    const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);

    const product = await prisma.productReview.upsert({
      where: { projectId_rowId: { projectId: project.id, rowId: productData.rowId } },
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

  // Lookup direto na API do ML (via meliFetch: OAuth + retry + rate-limit),
  // sem depender do webhook do n8n.
  const lookupRequest = buildMlLookupRequest(row, options);
  const mlPayload = await executeMlLookup(lookupRequest);

  const resolvedPayload = resolveMlLookupToImportPayload(row, mlPayload, options);
  const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);

  const product = await prisma.productReview.upsert({
    where: { projectId_rowId: { projectId: project.id, rowId: productData.rowId } },
    create: { ...productData, project: { connect: { id: project.id } }, candidates: { create: candidates } },
    update: { ...productData, project: { connect: { id: project.id } }, candidates: { deleteMany: {}, create: candidates } },
    include: { candidates: true }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id,
      type: "ml_lookup",
      direction: "internal",
      payload: toJsonString(lookupRequest),
      response: toJsonString(mlPayload),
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
    productReviewId: product.id,
    rowId: product.rowId,
    candidates: product.candidates.length,
    score: product.scoreChosen,
    confidence: product.confidenceLevel,
    linkParse: resolvedPayload.link_parse,
    linkDetected: Boolean(resolvedPayload.link_parse?.extracted_product_id || resolvedPayload.link_parse?.extracted_universal_product_id || resolvedPayload.link_parse?.extracted_item_id)
  });
}
