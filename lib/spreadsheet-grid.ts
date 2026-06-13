// Helpers da grade editavel de importacao (tipo Sheets).
//
// A fonte de verdade da tela de importacao deixou de ser um texto cru e passou
// a ser uma lista de linhas canonicas (uma chave por coluna de
// REQUIRED_SPREADSHEET_COLUMNS). Estas funcoes convertem texto colado/CSV para
// linhas canonicas e de volta para TSV (usado no modo "ver como texto").

import { REQUIRED_SPREADSHEET_COLUMNS, normalizeHeader } from "./spreadsheet";

export type SheetRow = Record<string, string>;

// Linha vazia com todas as colunas canonicas. Unidade ja vem preenchida porque
// e quase sempre "Unidade" e raramente muda.
export function emptyCanonicalRow(): SheetRow {
  const row: SheetRow = {};
  for (const column of REQUIRED_SPREADSHEET_COLUMNS) row[column] = "";
  row["Unidade"] = "Unidade";
  return row;
}

export function isRowEmpty(row: SheetRow): boolean {
  return !REQUIRED_SPREADSHEET_COLUMNS.some((column) => String(row[column] ?? "").trim());
}

// Converte uma tabela colada/CSV em linhas canonicas.
// - Se a primeira linha tiver pelo menos um cabecalho reconhecido, mapeia por
//   nome (colunas desconhecidas viram `unmapped` e sao ignoradas).
// - Senao, assume que nao ha cabecalho e mapeia por posicao na ordem canonica.
export function parseTableToCanonical(text: string): {
  rows: SheetRow[];
  recognizedHeader: boolean;
  unmapped: string[];
} {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return { rows: [], recognizedHeader: false, unmapped: [] };

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = splitLine(lines[0], delimiter).map((cell) => cell.trim());
  const canonicalNormalized = REQUIRED_SPREADSHEET_COLUMNS.map(normalizeHeader);

  // Para cada coluna de origem, descobre o indice da coluna canonica (ou -1).
  const headerMap = firstCells.map((cell) => canonicalNormalized.indexOf(normalizeHeader(cell)));
  const recognizedHeader = headerMap.some((index) => index >= 0);

  const unmapped: string[] = [];
  let columnToCanonical: number[];
  let dataLines: string[];

  if (recognizedHeader) {
    columnToCanonical = headerMap;
    firstCells.forEach((cell, index) => {
      if (headerMap[index] < 0 && cell) unmapped.push(cell);
    });
    dataLines = lines.slice(1);
  } else {
    // Sem cabecalho: posicional ate o numero de colunas canonicas.
    columnToCanonical = firstCells.map((_, index) => (index < REQUIRED_SPREADSHEET_COLUMNS.length ? index : -1));
    dataLines = lines;
  }

  const rows = dataLines
    .map((line) => {
      const values = splitLine(line, delimiter);
      const row = emptyCanonicalRow();
      values.forEach((value, index) => {
        const canonical = columnToCanonical[index];
        if (canonical >= 0) row[REQUIRED_SPREADSHEET_COLUMNS[canonical]] = String(value ?? "").trim();
      });
      return row;
    })
    .filter((row) => !isRowEmpty(row));

  return { rows, recognizedHeader, unmapped };
}

// Serializa as linhas canonicas em TSV com a linha de cabecalho padrao.
export function rowsToTsv(rows: SheetRow[]): string {
  const header = REQUIRED_SPREADSHEET_COLUMNS.join("\t");
  const body = rows.map((row) => REQUIRED_SPREADSHEET_COLUMNS.map((column) => cleanCell(row[column] ?? "")).join("\t"));
  return [header, ...body].join("\n");
}

export function cleanCell(value: string): string {
  return String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
}

export function detectDelimiter(header: string): string {
  if (header.includes("\t")) return "\t";
  const semicolons = (header.match(/;/g) || []).length;
  const commas = (header.match(/,/g) || []).length;
  return semicolons >= commas ? ";" : ",";
}

// Split que respeita aspas duplas (CSV padrao, com "" como aspas escapada).
export function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}
