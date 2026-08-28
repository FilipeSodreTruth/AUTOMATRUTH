// Tabela de medidas do slot "tabela-medidas" (unica arte que nao passa por IA):
// o operador digita os centimetros e o codigo so desenha. Por isso nada aqui
// normaliza unidade, converte numero ou "adivinha" valor — dado incompleto vira
// erro claro (validateSizeChart), nunca preenchimento automatico.

import { variationAttributes } from "./variation-display";

export type SizeChart = {
  columns: string[];
  rows: Array<{ size: string; values: string[] }>;
  note?: string;
};

const DEFAULT_COLUMNS = ["Largura", "Comprimento"];
const SIZE_KEY_RE = /^tamanho$|^size$|^tam$/i;

function sizeFromVariationName(name: string): string | null {
  const attr = variationAttributes(name).find((a) => SIZE_KEY_RE.test(a.key));
  return attr ? attr.value : null;
}

export function sizeChartSkeleton(variationNames: string[], columns?: string[]): SizeChart {
  const cols = columns && columns.length ? columns : DEFAULT_COLUMNS;
  const sizes: string[] = [];
  for (const name of variationNames) {
    const size = sizeFromVariationName(name);
    if (size && !sizes.includes(size)) sizes.push(size);
  }
  return {
    columns: cols,
    rows: sizes.map((size) => ({ size, values: cols.map(() => "") }))
  };
}

function splitLine(line: string, separator: string): string[] {
  return line.split(separator).map((cell) => cell.trim());
}

export function sizeChartFromPaste(text: string): SizeChart | null {
  const lines = String(text ?? "")
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== "");
  if (lines.length < 2) return null;

  const separator = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
  const header = splitLine(lines[0], separator);
  const columns = header.slice(1);

  const rows = lines.slice(1).map((line) => {
    const cells = splitLine(line, separator);
    return { size: cells[0] ?? "", values: cells.slice(1) };
  });

  return { columns, rows };
}

export function validateSizeChart(chart: SizeChart): string | null {
  if (!chart.columns || chart.columns.length === 0) {
    return "Adicione ao menos uma coluna de medida (ex.: Largura, Comprimento).";
  }
  if (!chart.rows || chart.rows.length === 0) {
    return "Adicione ao menos uma linha de tamanho.";
  }
  for (const row of chart.rows) {
    if (!row.size || !row.size.trim()) {
      return "Toda linha precisa de um tamanho preenchido.";
    }
    if (row.values.length !== chart.columns.length) {
      return `A linha do tamanho "${row.size}" tem ${row.values.length} valor(es), mas a tabela tem ${chart.columns.length} coluna(s). Preencha um valor por coluna.`;
    }
  }
  return null;
}

export function parseSizeChart(value: unknown): SizeChart | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as SizeChart).columns) ||
    !Array.isArray((parsed as SizeChart).rows)
  ) {
    return null;
  }
  return parsed as SizeChart;
}
