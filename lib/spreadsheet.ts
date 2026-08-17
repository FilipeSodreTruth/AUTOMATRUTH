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
