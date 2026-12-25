// Exporta produtos para CSV nas MESMAS colunas oficiais da importacao
// (REQUIRED_SPREADSHEET_COLUMNS), para o arquivo poder ser reimportado. Delimitador
// ";" (padrao do Excel BR; o parser detecta ; automaticamente). Funcao pura/testavel.

import {
  REQUIRED_SPREADSHEET_COLUMNS,
  SHEET_BLING_ID_COLUMN,
  SHEET_ID_COLUMN,
  SHEET_PARENT_SKU_COLUMN
} from "@/lib/spreadsheet";
import { SHEET_BLING_ATTRIBUTES_COLUMN } from "@/lib/spreadsheet";
import { readBlingAttributes } from "@/lib/bling-variation-attributes";
import { fromJsonString } from "@/lib/json";

export type ExportProductRow = {
  // Identidade que volta na planilha: e ela que faz o "Atualizar pela planilha"
  // reconhecer o produto mesmo com o SKU trocado.
  rowId: string;
  blingProductId?: string | null;
  parentSku?: string | null;
  sku: string | null;
  originalName: string;
  ncm: string | null;
  price: number | null;
  stock: number | null;
  cost: number | null;
  gtin: string | null;
  brand: string | null;
  relationType: string | null;
  productType: string | null;
  rawSpreadsheetData: string | null;
};

const firstNonEmpty = (...vals: unknown[]): string => {
  for (const v of vals) {
    const s = String(v ?? "").trim();
    if (s) return s;
  }
  return "";
};

// Um produto -> linha nas colunas oficiais. Usa os campos atuais do produto
// (sku/preco/estoque/etc., que podem ter sido editados) e cai no rawSpreadsheetData
// para o resto (pesos, medidas, descricao, link).
export function productToCsvRow(p: ExportProductRow): Record<string, string> {
  const s = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
  return {
    "Tipo de Produto": firstNonEmpty(p.relationType, p.productType, s["Tipo de Produto"], s.TipoProduto),
    "Código SKU": firstNonEmpty(p.sku, s.Codigo, s["Código SKU"]),
    "Nome do Produto": firstNonEmpty(p.originalName, s.Nome, s["Nome do Produto"]),
    NCM: firstNonEmpty(p.ncm, s.NCM),
    Unidade: firstNonEmpty(s.Unidade, "Un"),
    "Preço": p.price != null ? String(p.price).replace(".", ",") : firstNonEmpty(s["Preço"], s.Preco),
    Estoque: p.stock != null ? String(p.stock) : firstNonEmpty(s.Estoque),
    Custo: p.cost != null ? String(p.cost).replace(".", ",") : firstNonEmpty(s.Custo, s.custo, s["Custo (R$)"]),
    "Peso líquido (Kg)": firstNonEmpty(s.PesoLiquido, s["Peso líquido (Kg)"]),
    "Peso bruto (Kg)": firstNonEmpty(s.PesoBruto, s["Peso bruto (Kg)"]),
    "GTIN/EAN (Código de Barras)": firstNonEmpty(p.gtin, s.GTIN, s["GTIN/EAN (Código de Barras)"]),
    "Largura do Produto Embalado(cm)": firstNonEmpty(s.Largura, s["Largura do Produto Embalado(cm)"]),
    "Altura do Produto Embalado(cm)": firstNonEmpty(s.Altura, s["Altura do Produto Embalado(cm)"]),
    "Profundidade do produto Embalado(cm)": firstNonEmpty(s.Profundidade, s["Profundidade do produto Embalado(cm)"]),
    "Marca do produto": firstNonEmpty(p.brand, s.Marca, s["Marca do produto"]),
    "Principais informações do produto": firstNonEmpty(s.DescricaoCliente, s["Principais informações do produto"]),
    LinkAnuncio: firstNonEmpty(s.LinkAnuncio, s["Link do Anuncio"]),
    [SHEET_ID_COLUMN]: p.rowId,
    [SHEET_BLING_ID_COLUMN]: firstNonEmpty(p.blingProductId),
    [SHEET_PARENT_SKU_COLUMN]: p.parentSku ?? "",
    [SHEET_BLING_ATTRIBUTES_COLUMN]: readBlingAttributes(p.rawSpreadsheetData)
  };
}

// Escapa uma celula CSV: aspas se contiver ; " ou quebra de linha.
function csvCell(v: string): string {
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function productsToCsv(products: ExportProductRow[]): string {
  const cols = [...REQUIRED_SPREADSHEET_COLUMNS.slice(0, 2), SHEET_PARENT_SKU_COLUMN, ...REQUIRED_SPREADSHEET_COLUMNS.slice(2), SHEET_ID_COLUMN, SHEET_BLING_ID_COLUMN, SHEET_BLING_ATTRIBUTES_COLUMN];
  const header = cols.map(csvCell).join(";");
  const lines = products.map((p) => {
    const row = productToCsvRow(p);
    return cols.map((c) => csvCell(row[c] ?? "")).join(";");
  });
  return [header, ...lines].join("\r\n");
}
