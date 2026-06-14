// Helpers da grade editavel de importacao (tipo Sheets).
//
// A fonte de verdade da tela de importacao deixou de ser um texto cru e passou
// a ser uma lista de linhas canonicas (uma chave por coluna de
// REQUIRED_SPREADSHEET_COLUMNS). Estas funcoes convertem texto colado/CSV para
// linhas canonicas e de volta para TSV (usado no modo "ver como texto").

import { REQUIRED_SPREADSHEET_COLUMNS, normalizeHeader } from "./spreadsheet";

export type SheetRow = Record<string, string>;

// Apelidos de cabecalho: nomes alternativos comuns (de planilhas de fornecedor
// ou do Bling) que apontam para uma coluna canonica. Chave ja normalizada
// (minuscula, sem acento). Sem isso, "Largura do produto" nao bateria com
// "Largura do Produto Embalado(cm)" e a medida se perderia na importacao.
const HEADER_ALIASES: Record<string, string> = {
  "sku": "Código SKU",
  "codigo": "Código SKU",
  "cod": "Código SKU",
  "nome": "Nome do Produto",
  "tipo": "Tipo de Produto",
  "ean": "GTIN/EAN (Código de Barras)",
  "gtin": "GTIN/EAN (Código de Barras)",
  "codigo de barras": "GTIN/EAN (Código de Barras)",
  "largura": "Largura do Produto Embalado(cm)",
  "largura do produto": "Largura do Produto Embalado(cm)",
  "altura": "Altura do Produto Embalado(cm)",
  "altura do produto": "Altura do Produto Embalado(cm)",
  "profundidade": "Profundidade do produto Embalado(cm)",
  "profundidade do produto": "Profundidade do produto Embalado(cm)",
  "comprimento": "Profundidade do produto Embalado(cm)",
  "peso liquido": "Peso líquido (Kg)",
  "peso bruto": "Peso bruto (Kg)",
  "marca": "Marca do produto",
  "link": "LinkAnuncio",
  "link do anuncio": "LinkAnuncio",
  "link anuncio": "LinkAnuncio",
  "informacoes": "Principais informações do produto",
  "principais informacoes": "Principais informações do produto",
  "descricao": "Principais informações do produto",
  "descricao do produto": "Principais informações do produto"
};

// Linha vazia com todas as colunas canonicas. Unidade ja vem como "UN" (codigo do
// Bling), que e quase sempre o caso e raramente muda.
export function emptyCanonicalRow(): SheetRow {
  const row: SheetRow = {};
  for (const column of REQUIRED_SPREADSHEET_COLUMNS) row[column] = "";
  row["Unidade"] = "UN";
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
  // Tenta o nome exato e, se falhar, um apelido conhecido (HEADER_ALIASES).
  const headerMap = firstCells.map((cell) => {
    const normalized = normalizeHeader(cell);
    const exact = canonicalNormalized.indexOf(normalized);
    if (exact >= 0) return exact;
    const aliasTarget = HEADER_ALIASES[normalized];
    return aliasTarget ? REQUIRED_SPREADSHEET_COLUMNS.indexOf(aliasTarget) : -1;
  });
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
