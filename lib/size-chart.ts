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

// validateSizeChart e a porta de entrada que fala com o operador: nunca pode
// lancar excecao, mesmo com entrada malformada (tipo errado, campo ausente) —
// qualquer coisa fora do formato vira mensagem em pt-BR, nunca um crash.
export function validateSizeChart(chart: SizeChart): string | null {
  if (!chart || !isStringArray(chart.columns) || chart.columns.length === 0) {
    return "Adicione ao menos uma coluna de medida (ex.: Largura, Comprimento).";
  }
  // Coluna sem nome nao pode passar: o esqueleto nasce com celulas "" e
  // addColumn empurra "" - o PNG saia com o cabecalho em branco e o numero
  // alinhado embaixo dele, ou seja, medida lida na coluna errada.
  const columns = chart.columns.map((col) => col.trim());
  const semNome = columns.indexOf("");
  if (semNome >= 0) {
    return `A coluna ${semNome + 1} está sem nome. Escreva o que ela mede (ex.: Largura) ou remova a coluna.`;
  }
  if (!Array.isArray(chart.rows) || chart.rows.length === 0) {
    return "Adicione ao menos uma linha de tamanho.";
  }
  const seenSizes = new Set<string>();
  for (const row of chart.rows) {
    const size = typeof row?.size === "string" ? row.size.trim() : "";
    if (!size) {
      return "Toda linha precisa de um tamanho preenchido.";
    }
    if (seenSizes.has(size)) {
      return `O tamanho "${size}" aparece repetido na tabela — corrija ou remova a linha duplicada.`;
    }
    seenSizes.add(size);
    const values = Array.isArray(row?.values) ? row.values : [];
    if (values.length !== chart.columns.length) {
      return `A linha do tamanho "${size}" tem ${values.length} valor(es), mas a tabela tem ${chart.columns.length} coluna(s). Preencha um valor por coluna.`;
    }
    // Celula em branco vira quadrado vazio no PNG - o cliente compra sem saber a
    // medida. Preencher e obrigatorio; se a medida nao existe, remova a coluna.
    const vazia = values.findIndex((value) => typeof value !== "string" || value.trim() === "");
    if (vazia >= 0) {
      return `Preencha a medida de "${columns[vazia]}" no tamanho "${size}".`;
    }
  }
  return null;
}

// Limpa SO o espaco em volta - nao converte numero, nao arredonda, nao completa
// nada (ver o comentario do topo do arquivo). Existe porque o size era comparado
// com trim mas gravado cru: quem digitava " 4" via a arte desenhar " 4".
// Rodar DEPOIS de validateSizeChart, com a forma ja garantida.
export function normalizeSizeChart(chart: SizeChart): SizeChart {
  return {
    columns: chart.columns.map((col) => col.trim()),
    rows: chart.rows.map((row) => ({ size: row.size.trim(), values: row.values.map((value) => value.trim()) })),
    ...(chart.note === undefined ? {} : { note: chart.note.trim() })
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// Uma linha só é aceita se size for string não vazia e values um array de
// strings — qualquer outra forma (ex.: values como string solta) é JSON
// malformado e cai fora aqui, antes de chegar em validateSizeChart.
function isValidRow(value: unknown): value is { size: string; values: string[] } {
  if (!value || typeof value !== "object") return false;
  const row = value as { size?: unknown; values?: unknown };
  return typeof row.size === "string" && row.size.trim() !== "" && isStringArray(row.values);
}

export function parseSizeChart(value: unknown): SizeChart | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as { columns?: unknown; rows?: unknown; note?: unknown };
  if (!isStringArray(candidate.columns)) return null;
  if (!Array.isArray(candidate.rows) || !candidate.rows.every(isValidRow)) return null;
  if (candidate.note !== undefined && typeof candidate.note !== "string") return null;
  return candidate as SizeChart;
}
