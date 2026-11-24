import { expect, it } from "vitest";
import { buildOlistCsv } from "@/lib/olist-csv";
import type { ExportProduct } from "@/lib/erp-export-shared";

const header = `"ID","Código (SKU)","Descrição","Unidade","NCM (Classificação fiscal)","Origem","Preço","Valor IPI fixo","Observações","Situação","Estoque","Preço de custo","Cód do fornecedor","Fornecedor","Localização","Estoque máximo","Estoque mínimo","Peso líquido (Kg)","Peso bruto (Kg)","GTIN/EAN","GTIN/EAN tributável","Descrição complementar","CEST","Código de Enquadramento IPI","Formato embalagem","Largura embalagem","Altura Embalagem","Comprimento embalagem","Diâmetro embalagem","Tipo do produto","URL imagem 1","URL imagem 2","URL imagem 3","URL imagem 4","URL imagem 5","URL imagem 6","Categoria","Código do pai","Variações","Marca","Garantia","Sob encomenda","Preço promocional","URL imagem externa 1","URL imagem externa 2","URL imagem externa 3","URL imagem externa 4","URL imagem externa 5","URL imagem externa 6","Link do vídeo","Título SEO","Descrição SEO","Palavras chave SEO","Slug","Dias para preparação","Controlar lotes","Unidade por caixa","URL imagem externa 7","URL imagem externa 8","URL imagem externa 9","URL imagem externa 10","Markup","Permitir inclusão nas vendas","EX TIPI"`;

it("reproduz as 64 colunas do modelo Olist", () => {
  expect(buildOlistCsv([])).toBe(header);
});

it("exporta produtos e variações com SKU, preço decimal, fotos e atributos Olist", () => {
  const parent = {
    sku: "CAM-01", originalName: 'Camiseta, "Algodão"', relationType: "parent",
    price: 129.9, cost: 0, gtin: "00123", rawSpreadsheetData: "{}",
    aiGenerations: [], images: [], ownImages: '["https://example.com/foto.jpg"]'
  } as unknown as ExportProduct;
  const child = {
    ...parent, sku: "CAM-P", parentSku: parent.sku, relationType: "variation",
    originalName: "Camiseta Branca P", price: null, stock: 0,
    rawSpreadsheetData: '{"BlingVariationAttributes":"Cor:Branca;Tamanho:P"}'
  };
  const [, parentRow, childRow] = buildOlistCsv([parent, child]).split("\r\n");
  expect(parentRow).toContain('"","CAM-01","Camiseta, ""Algodão""","Un"');
  expect(parentRow).toContain('"129.90"');
  expect(parentRow).toContain('"00123"');
  expect(parentRow).toContain('"V","https://example.com/foto.jpg"');
  expect(childRow).toContain('"129.90"');
  expect(childRow).toContain('"Ativo","0","0.00"');
  expect(childRow).toContain('"CAM-01","Cor:Branca||Tamanho:P"');
});
