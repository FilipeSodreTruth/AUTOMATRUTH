import { normalizeSpreadsheetRow } from "@/lib/curation-engine";
import { normalizeRelationType } from "@/lib/relation-type";
import { SHEET_BLING_ID_COLUMN, SHEET_ID_COLUMN, SHEET_PARENT_SKU_COLUMN } from "@/lib/spreadsheet";

export type SyncProduct = {
  id: string;
  rowId: string;
  blingProductId: string | null;
  sku: string | null;
  parentSku: string | null;
  relationType: string | null;
  cost: number | null;
  rawSpreadsheetData: string | null;
};
export type SyncUpdate = { product: SyncProduct; rowIndex: number | null; sku: string; parentSku: string | null };
export type SyncCreation = { rowIndex: number; sku: string; parentSku: string | null };

export class SheetSyncValidationError extends Error {
  constructor(message: string, readonly rowIndex: number | null = null) {
    super(rowIndex == null ? message : `Linha ${rowIndex + 2}: ${message}`);
    this.name = "SheetSyncValidationError";
  }
}

function cell(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = String(row[key] ?? "").trim();
    if (value) return value;
  }
  return "";
}

function indexBy(products: readonly SyncProduct[], key: (p: SyncProduct) => string) {
  const index = new Map<string, SyncProduct[]>();
  for (const p of products) {
    const value = key(p);
    if (value) index.set(value, [...(index.get(value) ?? []), p]);
  }
  return index;
}

// Planeja pelo retrato original e valida o estado FINAL. Nao encadeia updateMany
// por SKU: A->B e B->A precisam preservar a identidade de cada familia.
export function planSheetSync(products: readonly SyncProduct[], rows: readonly Record<string, unknown>[]) {
  const byId = indexBy(products, p => String(p.rowId ?? "").trim());
  const byBling = indexBy(products, p => String(p.blingProductId ?? "").trim());
  const bySku = indexBy(products, p => String(p.sku ?? "").trim());
  const updates = new Map<string, SyncUpdate>();
  const creates: SyncCreation[] = [];
  const single = (candidates: SyncProduct[] | undefined, label: string, rowIndex: number) => {
    if ((candidates?.length ?? 0) > 1) throw new SheetSyncValidationError(`${label} duplicado ou ambiguo. Use um ID unico do CSV exportado.`, rowIndex);
    return candidates?.[0];
  };

  rows.forEach((row, rowIndex) => {
    const id = cell(row, SHEET_ID_COLUMN, "RowId", "row_id");
    const blingId = cell(row, SHEET_BLING_ID_COLUMN);
    let sku = cell(row, "Código SKU", "Codigo", "SKU");
    const identified = id ? single(byId.get(id), "ID", rowIndex) : undefined;
    if (id && !identified) throw new SheetSyncValidationError("ID nao encontrado neste projeto. Baixe novamente o CSV e preserve a coluna ID.", rowIndex);
    const bling = blingId ? single(byBling.get(blingId), "ID Bling", rowIndex) : undefined;
    if (identified && bling && identified.id !== bling.id) throw new SheetSyncValidationError("Os identificadores ID e ID Bling apontam para produtos diferentes.", rowIndex);
    if (blingId && !bling && !identified) throw new SheetSyncValidationError("ID Bling nao encontrado neste projeto.", rowIndex);
    let matched = identified ?? bling ?? single(bySku.get(sku), "SKU", rowIndex);
    if (!matched) {
      // CSV antigo encontrava codigos que a importacao removeu os hifens.
      const normalizedSku = String(normalizeSpreadsheetRow(row).Codigo ?? "");
      matched = single(bySku.get(normalizedSku), "SKU", rowIndex);
      if (matched) sku = normalizedSku;
    }
    if (!matched) {
      creates.push({ rowIndex, sku, parentSku: cell(row, SHEET_PARENT_SKU_COLUMN, "CodigoPai", "ParentSku", "Código Pai") || null });
      return;
    }
    if (updates.has(matched.id)) throw new SheetSyncValidationError("O mesmo produto aparece mais de uma vez no arquivo.", rowIndex);
    if (!sku) throw new SheetSyncValidationError("O SKU nao pode ficar vazio ao atualizar um produto.", rowIndex);
    const requestedParent = cell(row, SHEET_PARENT_SKU_COLUMN, "CodigoPai", "ParentSku", "Código Pai");
    if (requestedParent && normalizeRelationType(matched.relationType) !== "variation") {
      throw new SheetSyncValidationError("SKU do pai so pode ser informado para uma Variacao existente.", rowIndex);
    }
    updates.set(matched.id, { product: matched, rowIndex, sku, parentSku: matched.parentSku });
  });

  const finalSku = (p: SyncProduct) => updates.get(p.id)?.sku ?? String(p.sku ?? "").trim();
  const finalIndex = indexBy(products, finalSku);
  const newSkus = new Set<string>();
  for (const { rowIndex, sku } of creates) {
    if (sku && (newSkus.has(sku) || finalIndex.has(sku))) throw new SheetSyncValidationError(`SKU duplicado: ${sku}.`, rowIndex);
    if (sku) newSkus.add(sku);
  }
  for (const update of updates.values()) {
    if ((finalIndex.get(update.sku)?.length ?? 0) > 1) {
      throw new SheetSyncValidationError(`SKU duplicado no estado final: ${update.sku}.`, update.rowIndex);
    }
  }

  const renamedParents = indexBy(products.filter(p => normalizeRelationType(p.relationType) === "parent" && finalSku(p) !== p.sku), p => String(p.sku ?? "").trim());
  const resolveTarget = (requested: string) => {
    const normalized = String(normalizeSpreadsheetRow({ CodigoPai: requested }).ParentSku ?? "");
    for (const candidate of [requested, normalized]) {
      if (finalIndex.has(candidate)) return candidate;
      if (renamedParents.get(candidate)?.length === 1) return finalSku(renamedParents.get(candidate)![0]);
    }
    return requested;
  };
  for (const p of products) {
    if (normalizeRelationType(p.relationType) !== "variation") continue;
    const update = updates.get(p.id);
    const oldParent = String(p.parentSku ?? "").trim();
    if (!update && !renamedParents.has(oldParent)) continue;
    const requested = update?.rowIndex != null
      ? cell(rows[update.rowIndex], SHEET_PARENT_SKU_COLUMN, "CodigoPai", "ParentSku", "Código Pai") : "";
    const explicit = Boolean(requested && requested !== oldParent);
    let targetSku = oldParent;
    if (explicit) {
      // Prefere o codigo final digitado. Referencia antiga a outro pai renomeado
      // tambem funciona, desde que seja inequivoca.
      targetSku = resolveTarget(requested);
    } else if (renamedParents.has(oldParent)) {
      if (bySku.get(oldParent)?.length !== 1) throw new SheetSyncValidationError(`Vinculo ambiguo com o pai ${oldParent}. Corrija os SKUs duplicados antes de renomear.`, update?.rowIndex);
      targetSku = finalSku(renamedParents.get(oldParent)![0]);
    }
    const candidates = finalIndex.get(targetSku) ?? [];
    if (candidates.length !== 1 || candidates[0].id === p.id || normalizeRelationType(candidates[0].relationType) !== "parent") {
      throw new SheetSyncValidationError(`O SKU pai ${targetSku || "(vazio)"} da variacao ${finalSku(p)} deve corresponder a um unico Produto Principal deste projeto.`, update?.rowIndex);
    }
    if (update) update.parentSku = targetSku;
    else updates.set(p.id, { product: p, rowIndex: null, sku: finalSku(p), parentSku: targetSku });
  }

  for (const creation of creates) {
    const type = normalizeRelationType(rows[creation.rowIndex]["Tipo de Produto"] ?? rows[creation.rowIndex].RelationType ?? rows[creation.rowIndex].TipoProduto);
    if (type !== "variation") {
      if (creation.parentSku) throw new SheetSyncValidationError("SKU do pai so pode ser informado para uma Variacao.", creation.rowIndex);
      continue;
    }
    const target = resolveTarget(creation.parentSku ?? "");
    const candidates = finalIndex.get(target) ?? [];
    if (candidates.length !== 1 || normalizeRelationType(candidates[0].relationType) !== "parent") {
      throw new SheetSyncValidationError("Cadastre primeiro um Produto Principal unico neste projeto para o SKU pai informado.", creation.rowIndex);
    }
    creation.parentSku = target;
  }

  return { updates: [...updates.values()], creates };
}
