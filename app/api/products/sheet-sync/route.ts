import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";
import { importRow } from "@/lib/import-row";
import { fromJsonString, toJsonString } from "@/lib/json";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { planSheetSync, SheetSyncValidationError, type SyncCreation } from "@/lib/sheet-sync-plan";
import { SHEET_PARENT_SKU_COLUMN, validateSpreadsheetColumns } from "@/lib/spreadsheet";
import { SHEET_BLING_ATTRIBUTES_COLUMN } from "@/lib/spreadsheet";
import { BLING_ATTRIBUTES_KEY, normalizeBlingAttributes } from "@/lib/bling-variation-attributes";
import { normalizeName, parseBrazilianNumber, parseInteger } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Identidade: ID -> ID Bling -> SKU. Planeja o estado final antes das escritas
// para renomear familias e reassociar variacoes sem depender da ordem do CSV.
// Linhas novas sem identidade conhecida continuam no fluxo de importacao.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const payload = await request.json().catch(() => ({}));
  const rows: Record<string, unknown>[] = Array.isArray(payload.rows) ? payload.rows : [];
  if (!rows.length) return NextResponse.json({ ok: false, error: "Nenhuma linha recebida." }, { status: 400 });
  try {
    for (const row of rows) {
      if (Object.prototype.hasOwnProperty.call(row, SHEET_BLING_ATTRIBUTES_COLUMN)) {
        normalizeBlingAttributes(String(row[SHEET_BLING_ATTRIBUTES_COLUMN] ?? ""));
      }
    }
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Atributos inválidos." }, { status: 400 });
  }
  if (rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    return NextResponse.json({ ok: false, error: "Formato de linha invalido." }, { status: 400 });
  }
  const missing = validateSpreadsheetColumns(Object.keys(rows[0]));
  if (missing.length) return NextResponse.json({ ok: false, error: "Colunas obrigatorias ausentes", missingColumns: missing }, { status: 400 });

  let saved: { creates: SyncCreation[]; results: Array<Record<string, unknown>>; linkedVariationsUpdated: number };
  try {
    saved = await prisma.$transaction(async database => {
      const existing = await database.productReview.findMany({
        where: { projectId: project.id },
        select: { id: true, rowId: true, blingProductId: true, sku: true, parentSku: true, relationType: true, cost: true, rawSpreadsheetData: true }
      });
      const plan = planSheetSync(existing, rows);
      const results: Array<Record<string, unknown>> = [];
      let linkedVariationsUpdated = 0;
      for (const update of plan.updates) {
        const { product, rowIndex, sku, parentSku } = update;
        const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
        const data: Record<string, unknown> = { sku, parentSku };
        sheet.Codigo = sku;
        // O campo real e o espelho usado pelos exports mudam juntos.
        for (const alias of ["CodigoPai", "ParentSku", "Código Pai", SHEET_PARENT_SKU_COLUMN]) {
          if (parentSku) sheet[alias] = parentSku;
          else delete sheet[alias];
        }
        if (Object.prototype.hasOwnProperty.call(sheet, "Código SKU")) sheet["Código SKU"] = sku;
        let costChanged = false;
        let name: string | undefined;
        if (rowIndex != null) {
          const incoming = rows[rowIndex];
          if (Object.prototype.hasOwnProperty.call(incoming, SHEET_BLING_ATTRIBUTES_COLUMN)) {
            const attributes = normalizeBlingAttributes(String(incoming[SHEET_BLING_ATTRIBUTES_COLUMN] ?? ""));
            if (attributes && product.relationType !== "variation") throw new SheetSyncValidationError("Atributos do Bling só se aplicam a variações.", rowIndex);
            if (attributes) sheet[BLING_ATTRIBUTES_KEY] = attributes;
            else delete sheet[BLING_ATTRIBUTES_KEY];
          }
          const norm = normalizeSpreadsheetRow({ ...rows[rowIndex], LinhaPlanilha: rowIndex + 2 });
          name = norm.Nome;
          for (const field of ["Nome", "GTIN", "Marca", "NCM", "Preço", "Estoque", "PesoLiquido", "PesoBruto", "Largura", "Altura", "Profundidade", "DescricaoCliente", "Grupo"] as const) {
            sheet[field] = norm[field];
          }
          // Custo em branco preserva o valor e a aprovacao existentes.
          const hasCost = String(norm.Custo ?? "").trim() !== "";
          const cost = hasCost ? parseBrazilianNumber(norm.Custo) : product.cost;
          costChanged = hasCost && product.cost !== cost;
          if (hasCost) sheet.Custo = norm.Custo;
          Object.assign(data, {
            originalName: norm.Nome || undefined,
            normalizedName: norm.Nome ? normalizeName(norm.Nome) : undefined,
            gtin: norm.GTIN || null,
            brand: norm.Marca || null,
            ncm: norm.NCM || null,
            price: parseBrazilianNumber(norm["Preço"]),
            stock: parseInteger(norm.Estoque),
            cost
          });
        }
        data.rawSpreadsheetData = toJsonString(sheet);
        await database.productReview.update({ where: { id: product.id }, data });
        if (costChanged) {
          await database.marketplacePriceApproval.updateMany({
            where: { productReviewId: product.id, status: "approved" },
            data: { status: "stale", invalidatedAt: new Date() }
          });
        }
        if (parentSku !== product.parentSku) linkedVariationsUpdated += 1;
        if (rowIndex != null) results.push({ ok: true, action: "updated", rowIndex: rowIndex + 2, sku, name });
      }
      return { creates: plan.creates, results, linkedVariationsUpdated };
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 });
  } catch (error) {
    if (error instanceof SheetSyncValidationError) {
      return NextResponse.json({ ok: false, error: error.message, updated: 0, created: 0 }, { status: 400 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      return NextResponse.json({ ok: false, error: "Os produtos mudaram durante a atualizacao. Recarregue a planilha e tente novamente." }, { status: 409 });
    }
    return NextResponse.json({ ok: false, error: "Falha ao atualizar a planilha. Nenhuma alteracao deste lote foi salva." }, { status: 500 });
  }

  let created = 0;
  let failed = 0;
  const results = saved.results;
  const updated = results.length;
  // Lookup no ML acontece fora da transacao dos registros existentes.
  for (const { rowIndex, sku, parentSku } of saved.creates) {
    // O fallback linha+SKU pode ser o ID antigo de um produto ja renomeado.
    // Uma criacao recebe identidade nova e codigos iguais aos validados no plano.
    const row = { ...rows[rowIndex], RowId: randomUUID(), Codigo: sku, [SHEET_PARENT_SKU_COLUMN]: parentSku ?? "" };
    const result = await importRow(project.id, row, rowIndex + 2, { preserveSkus: true });
    if (result.ok) { created += 1; results.push({ ...result, action: "created" }); }
    else { failed += 1; results.push({ ...result, action: "create" }); }
  }
  return NextResponse.json({ ok: true, total: rows.length, updated, created, failed, linkedVariationsUpdated: saved.linkedVariationsUpdated, results });
}
