import {
  invalidIdentifier,
  invalidGtinIdentifier,
  type ComparisonInput,
} from "./comparison";
export type AssistantSheet = {
  name: string;
  headers: string[];
  rows: string[][];
  rowNumbers: number[];
  numericCells?: { row: number; column: number }[];
};
export type SheetPreview = { sheets: AssistantSheet[] };
export function mapAssistantSheet(
  sheet: AssistantSheet,
  mapping: { sku?: number; gtin?: number; name?: number },
): ComparisonInput[] {
  if (mapping.sku === undefined && mapping.gtin === undefined)
    throw Error("Mapeie SKU ou GTIN.");
  for (const index of Object.values(mapping))
    if (
      index !== undefined &&
      (!Number.isInteger(index) || index < 0 || index >= sheet.headers.length)
    )
      throw Error("Índice de coluna inválido.");
  if (
    sheet.numericCells?.some(
      (cell) =>
        cell.row > 1 &&
        (cell.column === mapping.sku || cell.column === mapping.gtin),
    )
  )
    throw Error(
      "Identificador numérico de XLSX exige revisão; converta a coluna para texto preservando zeros.",
    );
  return sheet.rows
    .map((row, i) => {
      const sku = mapping.sku === undefined ? "" : (row[mapping.sku] ?? ""),
        gtin = mapping.gtin === undefined ? "" : (row[mapping.gtin] ?? ""),
        name = mapping.name === undefined ? "" : (row[mapping.name] ?? "");
      if (
        invalidIdentifier(sku) ||
        invalidGtinIdentifier(gtin) ||
        /E\+NUMERIC$/.test(sku + gtin)
      )
        throw Error(
          `Identificador suspeito na linha ${sheet.rowNumbers[i]}. Use texto sem fórmulas.`,
        );
      return { row: sheet.rowNumbers[i] ?? i + 2, sku, gtin, name };
    })
    .filter((r) => r.sku.trim() || r.gtin.trim() || r.name.trim());
}
