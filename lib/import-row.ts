import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "@/lib/prohibited-products";

export type ImportRowResult =
  | {
      ok: true;
      productReviewId: string;
      rowId: string;
      sku: string | null;
      name: string;
      candidates: number;
      score: number | null;
      confidence: string | null;
      prohibited?: boolean;
      prohibitedMarketplaces?: string;
      prohibitedReason?: string;
      skippedMlLookup?: boolean;
    }
  | { ok: false; rowIndex: number; name: string; error: string };

// Importa/atualiza UMA linha da planilha num projeto (upsert por projectId+rowId).
// Extraido VERBATIM da rota /api/curation/products/bulk para ser reaproveitado
// tanto por ela quanto pela sincronizacao via planilha (sheet-sync).
// lineNumber = numero da linha na planilha (1a linha de dados = 2).
export async function importRow(projectId: string, row: Record<string, unknown>, lineNumber: number): Promise<ImportRowResult> {
  try {
    const rowWithLine = { ...row, LinhaPlanilha: lineNumber };
    const normalized = normalizeSpreadsheetRow(rowWithLine);

    // Produto proibido em marketplace: registra sem lookup no ML.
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
        where: { projectId_rowId: { projectId, rowId: productData.rowId } },
        create: { ...productData, project: { connect: { id: projectId } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason },
        update: { ...productData, project: { connect: { id: projectId } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason, candidates: { deleteMany: {} } }
      });
      await prisma.webhookLog.create({
        data: { productReviewId: product.id, type: "ml_lookup_skipped", direction: "internal", payload: toJsonString({ reason: "prohibited", marketplaces, matches: prohibitedMatches, row: normalized }), status: "success" }
      });
      return { ok: true, prohibited: true, prohibitedMarketplaces: marketplaces, prohibitedReason: reason, skippedMlLookup: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: 0, score: null, confidence: null };
    }

    if (normalized.RelationType === "variation") {
      const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {});
      const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
      const product = await prisma.productReview.upsert({
        where: { projectId_rowId: { projectId, rowId: productData.rowId } },
        create: { ...productData, project: { connect: { id: projectId } }, candidates: { create: candidates } },
        update: { ...productData, project: { connect: { id: projectId } }, candidates: { deleteMany: {}, create: candidates } },
        include: { candidates: true }
      });
      await prisma.webhookLog.create({
        data: { productReviewId: product.id, type: "ml_lookup_skipped", direction: "internal", payload: toJsonString({ reason: "variation", row: normalized }), status: "success" }
      });
      return { ok: true, skippedMlLookup: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: 0, score: null, confidence: product.confidenceLevel };
    }

    const lookupRequest = buildMlLookupRequest(rowWithLine);
    const mlPayload = await executeMlLookup(lookupRequest);
    const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, mlPayload);
    const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
    const product = await prisma.productReview.upsert({
      where: { projectId_rowId: { projectId, rowId: productData.rowId } },
      create: { ...productData, project: { connect: { id: projectId } }, candidates: { create: candidates } },
      update: { ...productData, project: { connect: { id: projectId } }, candidates: { deleteMany: {}, create: candidates } },
      include: { candidates: true }
    });
    await prisma.webhookLog.create({
      data: { productReviewId: product.id, type: "ml_lookup", direction: "internal", payload: toJsonString(lookupRequest), response: toJsonString(mlPayload), status: "success" }
    });
    return { ok: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: product.candidates.length, score: product.scoreChosen, confidence: product.confidenceLevel };
  } catch (error) {
    return { ok: false, rowIndex: lineNumber, name: String(row["Nome do Produto"] ?? ""), error: error instanceof Error ? error.message : "Erro desconhecido" };
  }
}
