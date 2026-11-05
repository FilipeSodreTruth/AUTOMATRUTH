export const REQUIRED_SPREADSHEET_COLUMNS = [
  "Tipo de Produto",
  "Código SKU",
  "Nome do Produto",
  "NCM",
  "Unidade",
  "Preço",
  "Estoque",
  "Custo",
  "Peso líquido (Kg)",
  "Peso bruto (Kg)",
  "GTIN/EAN (Código de Barras)",
  "Largura do Produto Embalado(cm)",
  "Altura do Produto Embalado(cm)",
  "Profundidade do produto Embalado(cm)",
  "Marca do produto",
  "Principais informações do produto",
  "LinkAnuncio"
];
export const SHEET_BLING_ATTRIBUTES_COLUMN = "Atributos no Bling";

// Colunas de IDENTIDADE da planilha. Saem no CSV exportado (no FIM) e voltam
// nele, mas NAO entram em REQUIRED_SPREADSHEET_COLUMNS: nao sao obrigatorias
// (planilha de fornecedor nao tem), nao aparecem na grade de importacao e ficar
// no fim evita deslocar a ordem posicional que o "colar so os dados" memoriza.
// SHEET_ID_COLUMN carrega o rowId interno - e o que faz o produto sobreviver a
// uma troca de SKU pela planilha (ver docs/superpowers/specs/
// 2026-09-17-identidade-produto-planilha-design.md).
export const SHEET_ID_COLUMN = "ID";
export const SHEET_BLING_ID_COLUMN = "ID Bling";
export const SHEET_PARENT_SKU_COLUMN = "SKU do pai";

export function normalizeHeader(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function validateSpreadsheetColumns(headers: string[]) {
  const normalizedHeaders = new Set(headers.map(normalizeHeader));
  return REQUIRED_SPREADSHEET_COLUMNS.filter((column) => !normalizedHeaders.has(normalizeHeader(column)));
}
