import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "@/lib/prohibited-products";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { validateSpreadsheetColumns } from "@/lib/spreadsheet";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de importar." }, { status: 400 });
  }

  const payload = await request.json();
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  if (!rows.length) return NextResponse.json({ ok: false, error: "Nenhuma linha recebida" }, { status: 400 });

  const headers = Object.keys(rows[0] ?? {});
  const missingColumns = validateSpreadsheetColumns(headers);
  if (missingColumns.length) {
    return NextResponse.json({ ok: false, error: "Colunas obrigatorias ausentes", missingColumns }, { status: 400 });
  }

  const setting = await prisma.setting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  const mlLookupUrl = setting.mlLookupWebhookUrl || process.env.N8N_WEBHOOK_ML_LOOKUP_URL;
  if (!mlLookupUrl) return NextResponse.json({ ok: false, error: "N8N_WEBHOOK_ML_LOOKUP_URL nao configurado" }, { status: 400 });

  const results = [];

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    try {
      const rowWithLine = { ...row, LinhaPlanilha: index + 2 };
      const normalized = normalizeSpreadsheetRow(rowWithLine);

      // Produto proibido em marketplace: registra com status "prohibited",
      // sem lookup no ML, e segue a importacao das demais linhas.
      const prohibitedMatches = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
      if (prohibitedMatches.length) {
        const marketplaces = prohibitedMarketplacesOf(prohibitedMatches).join(",");
        const reason = prohibitedMatches
          .map((match) => `${match.category}: "${match.term}"`)
          .filter((value, valueIndex, list) => list.indexOf(value) === valueIndex)
          .join("; ");
        const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {});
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

        results.push({
          ok: true,
          prohibited: true,
          prohibitedMarketplaces: marketplaces,
          prohibitedReason: reason,
          skippedMlLookup: true,
          productReviewId: product.id,
          rowId: product.rowId,
          sku: product.sku,
          name: product.originalName,
          candidates: 0,
          score: null,
          confidence: null
        });
        continue;
      }

      if (normalized.RelationType === "variation") {
        const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {});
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

        results.push({
          ok: true,
          skippedMlLookup: true,
          productReviewId: product.id,
          rowId: product.rowId,
          sku: product.sku,
          name: product.originalName,
          candidates: 0,
          score: null,
          confidence: product.confidenceLevel
        });
        continue;
      }

      const lookupRequest = buildMlLookupRequest(rowWithLine);
      const mlResponse = await fetch(mlLookupUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(lookupRequest)
      });
      const mlPayload = safeJson(await mlResponse.text());
      const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, mlPayload);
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

      results.push({
        ok: true,
        productReviewId: product.id,
        rowId: product.rowId,
        sku: product.sku,
        name: product.originalName,
        candidates: product.candidates.length,
        score: product.scoreChosen,
        confidence: product.confidenceLevel
      });
    } catch (error) {
      results.push({
        ok: false,
        rowIndex: index + 2,
        name: row["Nome do Produto"] ?? "",
        error: error instanceof Error ? error.message : "Erro desconhecido"
      });
    }
  }

  return NextResponse.json({
    ok: true,
    total: rows.length,
    imported: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    results
  });
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
