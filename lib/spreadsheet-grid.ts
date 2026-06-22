// Helpers da grade editavel de importacao (tipo Sheets).
//
// A fonte de verdade da tela de importacao deixou de ser um texto cru e passou
// a ser uma lista de linhas canonicas (uma chave por coluna de
// REQUIRED_SPREADSHEET_COLUMNS). Estas funcoes convertem texto colado/CSV para
// linhas canonicas e de volta para TSV (usado no modo "ver como texto").

import { REQUIRED_SPREADSHEET_COLUMNS, normalizeHeader } from "./spreadsheet";

export type SheetRow = Record<string, string>;

// Mapa de colunas APRENDIDO de um cabecalho: para cada indice de coluna de origem
// (na ordem em que a planilha do usuario as exporta), qual coluna canonica recebe
// o valor (ou null se aquela coluna nao mapeia em nada). Como a planilha do
// usuario tem sempre a MESMA ordem, memorizamos esse mapa uma vez (colando com
// cabecalho) e dai em diante ele permite colar SO os dados, sem cabecalho.
export type ColumnMapping = (string | null)[];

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

// Casa uma celula de cabecalho com a coluna canonica correspondente (nome exato
// ou apelido conhecido). Devolve o NOME da coluna canonica ou null.
function matchHeaderCell(cell: string): string | null {
  const normalized = normalizeHeader(cell);
  const exact = REQUIRED_SPREADSHEET_COLUMNS.find((column) => normalizeHeader(column) === normalized);
  if (exact) return exact;
  return HEADER_ALIASES[normalized] ?? null;
}

// Deriva o mapa de colunas a partir de uma linha de cabecalho (texto cru).
export function deriveMappingFromHeader(text: string): ColumnMapping {
  const line = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const delimiter = detectDelimiter(line);
  return splitLine(line, delimiter).map((cell) => matchHeaderCell(cell.trim()));
}

export function mappingHasMatch(mapping?: ColumnMapping | null): boolean {
  return Boolean(mapping && mapping.some((column) => column));
}

// A planilha do usuario tem sempre a mesma ordem de colunas. Memorizamos o mapa
// aprendido (ao colar/arrastar UMA vez com cabecalho) no localStorage do browser
// para que depois ele cole SO os dados. Helpers compartilhados pelos componentes
// de importacao (grade e drag-and-drop). Guardam `window` (no-op no servidor).
export const PASTE_MAP_KEY = "automatruth.pasteColumnMapping.v1";

export function readSavedMapping(): ColumnMapping | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PASTE_MAP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((column) => (typeof column === "string" ? column : null)) : null;
  } catch {
    return null;
  }
}

export function writeSavedMapping(mapping: ColumnMapping | null) {
  if (typeof window === "undefined") return;
  try {
    if (mapping) window.localStorage.setItem(PASTE_MAP_KEY, JSON.stringify(mapping));
    else window.localStorage.removeItem(PASTE_MAP_KEY);
  } catch {
    /* localStorage indisponivel: segue sem memorizar */
  }
}

// Converte uma tabela colada/CSV em linhas canonicas.
// - Se a primeira linha tiver pelo menos um cabecalho reconhecido, mapeia por
//   nome (colunas desconhecidas viram `unmapped`) e devolve o mapa em `mapping`
//   (para o chamador MEMORIZAR a ordem da planilha do usuario).
// - Senao, se um `savedMapping` foi passado (ordem ja aprendida), mapeia por
//   posicao usando esse mapa - permite colar SO os dados, sem cabecalho.
// - Senao, cai no posicional pela ordem canonica (comportamento antigo).
export function parseTableToCanonical(text: string, savedMapping?: ColumnMapping | null): {
  rows: SheetRow[];
  recognizedHeader: boolean;
  unmapped: string[];
  mapping: ColumnMapping | null;
  usedSavedMapping: boolean;
} {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return { rows: [], recognizedHeader: false, unmapped: [], mapping: null, usedSavedMapping: false };

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = splitLine(lines[0], delimiter).map((cell) => cell.trim());

  // Mapa derivado do cabecalho (nome canonico por coluna de origem, ou null).
  const headerMapping = firstCells.map(matchHeaderCell);
  const recognizedHeader = mappingHasMatch(headerMapping);

  const unmapped: string[] = [];
  let columnNames: ColumnMapping; // coluna canonica por indice de origem (ou null)
  let dataLines: string[];
  let mapping: ColumnMapping | null = null;
  let usedSavedMapping = false;

  if (recognizedHeader) {
    columnNames = headerMapping;
    firstCells.forEach((cell, index) => {
      if (!headerMapping[index] && cell) unmapped.push(cell);
    });
    dataLines = lines.slice(1);
    mapping = headerMapping; // devolve para memorizar
  } else if (mappingHasMatch(savedMapping)) {
    // Sem cabecalho, mas ja aprendemos a ordem: aplica o mapa salvo por posicao.
    columnNames = savedMapping as ColumnMapping;
    dataLines = lines;
    usedSavedMapping = true;
  } else {
    // Sem cabecalho e sem mapa salvo: posicional pela ordem canonica.
    columnNames = firstCells.map((_, index) => REQUIRED_SPREADSHEET_COLUMNS[index] ?? null);
    dataLines = lines;
  }

  const rows = dataLines
    .map((line) => {
      const values = splitLine(line, delimiter);
      const row = emptyCanonicalRow();
      values.forEach((value, index) => {
        const column = columnNames[index];
        if (column) row[column] = String(value ?? "").trim();
      });
      return row;
    })
    .filter((row) => !isRowEmpty(row));

  return { rows, recognizedHeader, unmapped, mapping, usedSavedMapping };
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
