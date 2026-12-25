// Helpers da grade editavel de importacao (tipo Sheets).
//
// A fonte de verdade da tela de importacao deixou de ser um texto cru e passou
// a ser uma lista de linhas canonicas (uma chave por coluna de
// REQUIRED_SPREADSHEET_COLUMNS). Estas funcoes convertem texto colado/CSV para
// linhas canonicas e de volta para TSV (usado no modo "ver como texto").

import {
  REQUIRED_SPREADSHEET_COLUMNS,
  SHEET_BLING_ID_COLUMN,
  SHEET_ID_COLUMN,
  SHEET_PARENT_SKU_COLUMN,
  SHEET_BLING_ATTRIBUTES_COLUMN,
  normalizeHeader
} from "./spreadsheet";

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
  "codigo pai": SHEET_PARENT_SKU_COLUMN,
  "codigopai": SHEET_PARENT_SKU_COLUMN,
  "parentsku": SHEET_PARENT_SKU_COLUMN,
  "sku pai": SHEET_PARENT_SKU_COLUMN,
  "sku do pai": SHEET_PARENT_SKU_COLUMN,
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
  "descricao do produto": "Principais informações do produto",
  "descricao complementar": "Principais informações do produto",
  "descricao complemnetar": "Principais informações do produto", // erro de digitacao comum nas planilhas
  // Colunas de identidade (CSV exportado por nos, ou planilha vinda do Bling).
  "id": SHEET_ID_COLUMN,
  "id automatruth": SHEET_ID_COLUMN,
  "id interno": SHEET_ID_COLUMN,
  "id bling": SHEET_BLING_ID_COLUMN,
  "codigo bling": SHEET_BLING_ID_COLUMN,
  "id do produto no bling": SHEET_BLING_ID_COLUMN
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
  const exact = [...REQUIRED_SPREADSHEET_COLUMNS, SHEET_ID_COLUMN, SHEET_BLING_ID_COLUMN, SHEET_PARENT_SKU_COLUMN, SHEET_BLING_ATTRIBUTES_COLUMN]
    .find((column) => normalizeHeader(column) === normalized);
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
// O mapa e POR PROJETO (cada fornecedor/projeto pode ter outra ordem de colunas):
// a chave leva o projectId. Sem projectId cai na chave global (legado/compat).
export const PASTE_MAP_KEY = "automatruth.pasteColumnMapping.v1";

function mappingKey(projectId?: string | null) {
  return projectId ? `${PASTE_MAP_KEY}:${projectId}` : PASTE_MAP_KEY;
}

export function readSavedMapping(projectId?: string | null): ColumnMapping | null {
  if (typeof window === "undefined") return null;
  try {
    // Mapa do projeto; se ainda nao houver, cai no global legado (migracao suave).
    const raw =
      window.localStorage.getItem(mappingKey(projectId)) ||
      (projectId ? window.localStorage.getItem(PASTE_MAP_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((column) => (typeof column === "string" ? column : null)) : null;
  } catch {
    return null;
  }
}

export function writeSavedMapping(mapping: ColumnMapping | null, projectId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    const key = mappingKey(projectId);
    if (mapping) window.localStorage.setItem(key, JSON.stringify(mapping));
    else window.localStorage.removeItem(key);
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
  // Delimitador pelo cabecalho (1a linha fisica nao-vazia; cabecalho nunca tem
  // quebra de linha dentro de aspas).
  const headerLine = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const delimiter = detectDelimiter(headerLine);

  // Tokeniza RESPEITANDO ASPAS tambem nas quebras de linha: uma descricao com
  // \n dentro de aspas continua sendo UMA celula (antes quebrava em varias linhas
  // e embaralhava todas as colunas).
  const matrix = parseDelimited(text, delimiter);
  if (!matrix.length) return { rows: [], recognizedHeader: false, unmapped: [], mapping: null, usedSavedMapping: false };

  const firstCells = matrix[0].map((cell) => cell.trim());

  // Mapa derivado do cabecalho (nome canonico por coluna de origem, ou null).
  const headerMapping = firstCells.map(matchHeaderCell);
  const recognizedHeader = mappingHasMatch(headerMapping);

  const unmapped: string[] = [];
  let columnNames: ColumnMapping; // coluna canonica por indice de origem (ou null)
  let dataRows: string[][];
  let mapping: ColumnMapping | null = null;
  let usedSavedMapping = false;

  if (recognizedHeader) {
    columnNames = headerMapping;
    firstCells.forEach((cell, index) => {
      if (!headerMapping[index] && cell) unmapped.push(cell);
    });
    dataRows = matrix.slice(1);
    mapping = headerMapping; // devolve para memorizar
  } else if (mappingHasMatch(savedMapping)) {
    // Sem cabecalho, mas ja aprendemos a ordem: aplica o mapa salvo por posicao.
    columnNames = savedMapping as ColumnMapping;
    dataRows = matrix;
    usedSavedMapping = true;
  } else {
    // Sem cabecalho e sem mapa salvo: posicional pela ordem canonica.
    columnNames = firstCells.map((_, index) => REQUIRED_SPREADSHEET_COLUMNS[index] ?? null);
    dataRows = matrix;
  }

  const rows = dataRows
    .map((values) => {
      const row = emptyCanonicalRow();
      values.forEach((value, index) => {
        const column = columnNames[index];
        if (!column) return;
        const v = String(value ?? "").trim();
        // Quando duas colunas de origem mapeiam pra MESMA canonica (ex.: "Principais
        // informacoes" vazia + "Descricao complementar" preenchida), nao deixa a
        // vazia apagar a preenchida.
        if (v || !String(row[column] ?? "").trim()) row[column] = v;
      });
      return row;
    })
    .filter((row) => !isRowEmpty(row));

  return { rows, recognizedHeader, unmapped, mapping, usedSavedMapping };
}

// Serializa as linhas canonicas em TSV com a linha de cabecalho padrao.
export function rowsToTsv(rows: SheetRow[], columns: string[] = REQUIRED_SPREADSHEET_COLUMNS): string {
  const header = columns.join("\t");
  const body = rows.map((row) => columns.map((column) => {
    const value = String(row[column] ?? "");
    return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join("\t"));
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

// Tokeniza um CSV/TSV inteiro em linhas de celulas, RESPEITANDO ASPAS DUPLAS
// (CSV padrao): delimitadores E quebras de linha dentro de aspas fazem parte da
// celula (ex.: descricao multi-linha). "" e aspas escapada. Descarta linhas
// totalmente vazias. Resolve o bug de descricoes com \n embaralharem as colunas.
export function parseDelimited(text: string, delimiter: string, preserveEmptyRows = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && next === "\n") i++; // \r\n conta como uma quebra
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  // No clipboard, linhas vazias fazem parte do retângulo. Uma quebra final é
  // apenas o terminador da última linha (inclusive quando ela está vazia).
  if (preserveEmptyRows) {
    if (/[\r\n]$/.test(text) && rows.length > 1) rows.pop();
    return rows;
  }
  // Remove linhas totalmente vazias (ex.: quebra no fim do arquivo).
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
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
    } else if (char === '"' && (quoted || current.trim() === "")) {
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
