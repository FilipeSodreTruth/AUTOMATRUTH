import { descriptionHtmlForExport } from "@/lib/ai-copy";
import { resolveBlingAttributes } from "@/lib/bling-variation-attributes";
import { comAvisoIlustrativo, firstFilled, resolveImageLinks, type ExportProduct } from "@/lib/erp-export-shared";
import { fromJsonString } from "@/lib/json";
import { productToCsvRow, type ExportProductRow } from "@/lib/sheet-csv";

const columns = [
  "ID", "Código (SKU)", "Descrição", "Unidade",
  "NCM (Classificação fiscal)", "Origem", "Preço", "Valor IPI fixo",
  "Observações", "Situação", "Estoque", "Preço de custo",
  "Cód do fornecedor", "Fornecedor", "Localização", "Estoque máximo",
  "Estoque mínimo", "Peso líquido (Kg)", "Peso bruto (Kg)", "GTIN/EAN",
  "GTIN/EAN tributável", "Descrição complementar", "CEST", "Código de Enquadramento IPI",
  "Formato embalagem", "Largura embalagem", "Altura Embalagem", "Comprimento embalagem",
  "Diâmetro embalagem", "Tipo do produto", "URL imagem 1", "URL imagem 2",
  "URL imagem 3", "URL imagem 4", "URL imagem 5", "URL imagem 6",
  "Categoria", "Código do pai", "Variações", "Marca",
  "Garantia", "Sob encomenda", "Preço promocional", "URL imagem externa 1",
  "URL imagem externa 2", "URL imagem externa 3", "URL imagem externa 4", "URL imagem externa 5",
  "URL imagem externa 6", "Link do vídeo", "Título SEO", "Descrição SEO",
  "Palavras chave SEO", "Slug", "Dias para preparação", "Controlar lotes",
  "Unidade por caixa", "URL imagem externa 7", "URL imagem externa 8", "URL imagem externa 9",
  "URL imagem externa 10", "Markup", "Permitir inclusão nas vendas", "EX TIPI",
];

function decimal(value: unknown, fractionDigits?: number): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  const number = Number(normalized);
  if (!Number.isFinite(number)) return "";
  return fractionDigits === undefined ? String(number) : number.toFixed(fractionDigits);
}

function csvCell(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

type OlistCsvProduct = ExportProductRow & Pick<
  ExportProduct,
  "olistProductId" | "plainPrintMode" | "ownImages" | "images" | "project" | "aiGenerations"
>;

export function buildOlistCsv(products: OlistCsvProduct[]): string {
  const bySku = new Map(products.filter((p) => p.sku).map((p) => [p.sku, p]));
  const rows = products.map((product) => {
    const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
    const fields = productToCsvRow(product);
    const isVariation = product.relationType === "variation";
    const parent = isVariation && product.parentSku ? bySku.get(product.parentSku) : undefined;
    const ai = product.aiGenerations[0];
    const description = ai?.descriptionHtml ? descriptionHtmlForExport(ai) : firstFilled(
      sheet["Descrição complementar"], fields["Principais informações do produto"]
    );
    const row: Record<string, unknown> = {
      ...sheet,
      ID: product.olistProductId,
      "Código (SKU)": firstFilled(fields["Código SKU"], sheet["Código (SKU)"]),
      "Descrição": firstFilled(ai?.titleSeo, product.originalName),
      Unidade: fields.Unidade,
      "NCM (Classificação fiscal)": firstFilled(fields.NCM, sheet["NCM (Classificação fiscal)"]),
      "Preço": decimal(firstFilled(product.price, fields["Preço"], parent?.price), 2),
      "Situação": firstFilled(sheet["Situação"], sheet.Situacao, "Ativo"),
      Estoque: fields.Estoque,
      "Preço de custo": decimal(firstFilled(product.cost, sheet["Preço de custo"], fields.Custo), 2),
      "Peso líquido (Kg)": decimal(fields["Peso líquido (Kg)"]),
      "Peso bruto (Kg)": decimal(fields["Peso bruto (Kg)"]),
      "GTIN/EAN": firstFilled(fields["GTIN/EAN (Código de Barras)"], sheet["GTIN/EAN"]),
      "Descrição complementar": comAvisoIlustrativo(String(description ?? ""), product.plainPrintMode),
      "Largura embalagem": decimal(firstFilled(fields["Largura do Produto Embalado(cm)"], sheet["Largura embalagem"])),
      "Altura Embalagem": decimal(firstFilled(fields["Altura do Produto Embalado(cm)"], sheet["Altura Embalagem"])),
      "Comprimento embalagem": decimal(firstFilled(fields["Profundidade do produto Embalado(cm)"], sheet["Comprimento embalagem"])),
      "Tipo do produto": product.relationType === "parent" ? "V" : isVariation ? "S" : sheet["Tipo do produto"] === "K" ? "K" : "S",
      "Código do pai": isVariation ? product.parentSku : "",
      "Variações": isVariation
        ? firstFilled(sheet["Variações"], resolveBlingAttributes(product, parent?.originalName ?? "").replace(/;/g, "||"))
        : "",
      Marca: fields["Marca do produto"],
      "Título SEO": firstFilled(ai?.titleSeo, sheet["Título SEO"])
    };
    const links = resolveImageLinks(product);
    for (const [index, link] of links.slice(0, 6).entries()) row[`URL imagem ${index + 1}`] = link;
    return columns.map((column) => csvCell(row[column])).join(",");
  });
  return [columns.map(csvCell).join(","), ...rows].join("\r\n");
}
