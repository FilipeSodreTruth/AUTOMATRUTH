import type { Prisma } from "@prisma/client";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "@/lib/prohibited-products";
import { parseBrazilianNumber } from "@/lib/utils";
import type { SpreadsheetNormalizationOptions } from "@/lib/curation-engine";

// Roda o upsert dentro de uma transacao e invalida aprovacoes de preco aprovadas
// quando o custo de um produto JA EXISTENTE mudou de verdade (mesmo padrao do
// Finding 1 em app/api/products/sheet-sync/route.ts). Compartilhado pelos 3
// pontos de upsert desta funcao (proibido / variacao / normal).
// Tipagem propositalmente frouxa (any) nos args: o generico do Prisma pra upsert
// so infere o payload certo (ex.: `include: { candidates: true }`) com o literal
// passado DIRETO na chamada - encapsular isso genericamente sem duplicar o tipo em
// cada um dos 3 pontos de chamada nao vale a complexidade pra um helper interno.
async function upsertAndInvalidateCost(upsertArgs: Prisma.ProductReviewUpsertArgs, costChanged: boolean): Promise<any> {
  return prisma.$transaction(async (database) => {
    const product = await database.productReview.upsert(upsertArgs as never);
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: product.id, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
    return product;
  });
}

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
export async function importRow(projectId: string, row: Record<string, unknown>, lineNumber: number, options: SpreadsheetNormalizationOptions = {}): Promise<ImportRowResult> {
  try {
    const rowWithLine = { ...row, LinhaPlanilha: lineNumber };
    const normalized = normalizeSpreadsheetRow(rowWithLine, 0, options);

    // Custo: mesma regra do Finding 1 (sheet-sync/route.ts) - emptyCanonicalRow()
    // (lib/spreadsheet-grid.ts) sempre inicializa a coluna Custo com "", entao uma
    // planilha/linha sem custo preenchido nunca deve apagar o custo de um produto
    // ja existente ao ser reimportada (o bulk import bate no mesmo projectId+rowId
    // via upsert). Celula em branco = "nao mexer", nunca "zerar".
    const hasCusto = String(normalized.Custo ?? "").trim() !== "";
    const incomingCost = hasCusto ? parseBrazilianNumber(normalized.Custo) : null;
    // ponytail: uma query extra por linha so pra checar o custo atual; se o bulk
    // import de planilhas grandes (milhares de linhas) virar gargalo, buscar tudo
    // de uma vez fora do loop (como sheet-sync/route.ts ja faz) em vez de por linha.
    const existingProduct = await prisma.productReview.findUnique({
      where: { projectId_rowId: { projectId, rowId: normalized.RowId } },
      select: { cost: true }
    });
    const finalCost = hasCusto ? incomingCost : (existingProduct?.cost ?? null);
    const costChanged = existingProduct != null && hasCusto && existingProduct.cost !== incomingCost;

    // Produto proibido em marketplace: registra sem lookup no ML.
    const prohibitedMatches = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
    if (prohibitedMatches.length) {
      const marketplaces = prohibitedMarketplacesOf(prohibitedMatches).join(",");
      const reason = prohibitedMatches
        .map((match) => `${match.category}: "${match.term}"`)
        .filter((value, valueIndex, list) => list.indexOf(value) === valueIndex)
        .join("; ");
      const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {}, options);
      const { productData } = buildPersistenceFromResolvedPayload(resolvedPayload);
      const product = await upsertAndInvalidateCost({
        where: { projectId_rowId: { projectId, rowId: productData.rowId } },
        create: { ...productData, project: { connect: { id: projectId } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason },
        update: { ...productData, cost: finalCost, project: { connect: { id: projectId } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason, candidates: { deleteMany: {} } }
      }, costChanged);
      await prisma.webhookLog.create({
        data: { productReviewId: product.id, type: "ml_lookup_skipped", direction: "internal", payload: toJsonString({ reason: "prohibited", marketplaces, matches: prohibitedMatches, row: normalized }), status: "success" }
      });
      return { ok: true, prohibited: true, prohibitedMarketplaces: marketplaces, prohibitedReason: reason, skippedMlLookup: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: 0, score: null, confidence: null };
    }

    if (normalized.RelationType === "variation") {
      const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, {}, options);
      const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
      const product = await upsertAndInvalidateCost({
        where: { projectId_rowId: { projectId, rowId: productData.rowId } },
        create: { ...productData, project: { connect: { id: projectId } }, candidates: { create: candidates } },
        update: { ...productData, cost: finalCost, project: { connect: { id: projectId } }, candidates: { deleteMany: {}, create: candidates } },
        include: { candidates: true }
      }, costChanged);
      await prisma.webhookLog.create({
        data: { productReviewId: product.id, type: "ml_lookup_skipped", direction: "internal", payload: toJsonString({ reason: "variation", row: normalized }), status: "success" }
      });
      return { ok: true, skippedMlLookup: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: 0, score: null, confidence: product.confidenceLevel };
    }

    const lookupRequest = buildMlLookupRequest(rowWithLine, options);
    const mlPayload = await executeMlLookup(lookupRequest);
    const resolvedPayload = resolveMlLookupToImportPayload(rowWithLine, mlPayload, options);
    const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);
    const product = await upsertAndInvalidateCost({
      where: { projectId_rowId: { projectId, rowId: productData.rowId } },
      create: { ...productData, project: { connect: { id: projectId } }, candidates: { create: candidates } },
      update: { ...productData, cost: finalCost, project: { connect: { id: projectId } }, candidates: { deleteMany: {}, create: candidates } },
      include: { candidates: true }
    }, costChanged);
    await prisma.webhookLog.create({
      data: { productReviewId: product.id, type: "ml_lookup", direction: "internal", payload: toJsonString(lookupRequest), response: toJsonString(mlPayload), status: "success" }
    });
    return { ok: true, productReviewId: product.id, rowId: product.rowId, sku: product.sku, name: product.originalName, candidates: product.candidates.length, score: product.scoreChosen, confidence: product.confidenceLevel };
  } catch (error) {
    return { ok: false, rowIndex: lineNumber, name: String(row["Nome do Produto"] ?? ""), error: error instanceof Error ? error.message : "Erro desconhecido" };
  }
}
