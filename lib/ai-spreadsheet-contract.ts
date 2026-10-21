import { REQUIRED_SPREADSHEET_COLUMNS, SHEET_PARENT_SKU_COLUMN } from "@/lib/spreadsheet";
import { normalizeRelationType } from "@/lib/relation-type";
import type { SheetRow } from "@/lib/spreadsheet-grid";

export const AI_SPREADSHEET_COLUMNS = [...REQUIRED_SPREADSHEET_COLUMNS.slice(0,2), SHEET_PARENT_SKU_COLUMN, ...REQUIRED_SPREADSHEET_COLUMNS.slice(2)];
export const AI_SPREADSHEET_MAX_CHARS = 150_000;
export const AI_SPREADSHEET_MAX_ROWS = 200;
export type AiSpreadsheetIssue = { row: number; field: string; message: string; severity: "warning" | "error" };
export type AiSpreadsheetPreview = { rows: SheetRow[]; warnings: AiSpreadsheetIssue[]; model: string; elapsedMs: number; costUSD: number | null };
export const AI_SPREADSHEET_NUMERIC_COLUMNS = ["Custo","Preço","Estoque","Peso líquido (Kg)","Peso bruto (Kg)","Largura do Produto Embalado(cm)","Altura do Produto Embalado(cm)","Profundidade do produto Embalado(cm)"];

export function validateAiSpreadsheetRows(rows: SheetRow[]): AiSpreadsheetIssue[] {
  const issues: AiSpreadsheetIssue[] = [];
  const bySku = new Map<string, SheetRow[]>();
  for (const row of rows) {
    const sku = (row["Código SKU"]??"").trim();
    if (sku) bySku.set(sku,[...(bySku.get(sku)??[]),row]);
  }
  rows.forEach((r,index) => {
    const add = (field:string,message:string,severity:"warning"|"error"="error") => issues.push({row:index+1,field,message,severity});
    const sku=(r["Código SKU"]??"").trim();
    const type=normalizeRelationType(r["Tipo de Produto"]);
    if (!sku) add("Código SKU","Informe o SKU do produto.");
    else if ((bySku.get(sku)?.length??0)>1) add("Código SKU",`SKU repetido na planilha: ${sku}.`);
    if (!r["Nome do Produto"]?.trim()) add("Nome do Produto","Informe o nome ou os atributos da variação.");
    if (!type) add("Tipo de Produto","Selecione o tipo do produto.");
    const parent=(r[SHEET_PARENT_SKU_COLUMN]??"").trim();
    if (type==="variation") {
      const matches=bySku.get(parent)??[];
      if (!parent) add(SHEET_PARENT_SKU_COLUMN,"Informe o SKU do pai da variação.");
      else if (parent===sku || matches.length!==1 || normalizeRelationType(matches[0]["Tipo de Produto"])!=="parent") add(SHEET_PARENT_SKU_COLUMN,`O SKU ${parent} precisa identificar um único produto principal nesta planilha.`);
    } else if (parent) add(SHEET_PARENT_SKU_COLUMN,"Apenas variações podem ter SKU do pai.");
    if (!r.Custo?.trim()) add("Custo","Custo não informado. Confira antes de importar.","warning");
    for (const field of AI_SPREADSHEET_NUMERIC_COLUMNS) {
      const value=(r[field]??"").trim();
      if (!value) continue;
      const normalized=value.includes(",")?value.replace(/\./g,"").replace(",","."):value;
      if (!/^\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(Number(normalized))) add(field,"Use um número maior ou igual a zero, sem moeda ou unidade.");
    }
  });
  return issues;
}
