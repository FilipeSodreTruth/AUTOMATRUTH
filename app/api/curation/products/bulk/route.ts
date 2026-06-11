import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { validateSpreadsheetColumns } from "@/lib/spreadsheet";

export async function POST(request: Request) {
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

      if (normalized.RelationType === "variation") {
        const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {});
        const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
        const product = await prisma.productReview.upsert({
          where: { rowId: productData.rowId },
          create: { ...productData, candidates: { create: candidates } },
          update: { ...productData, candidates: { deleteMany: {}, create: candidates } },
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
        create: { ...productData, candidates: { create: candidates } },
        update: { ...productData, candidates: { deleteMany: {}, create: candidates } },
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
