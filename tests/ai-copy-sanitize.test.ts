import { describe, it, expect } from "vitest";
import { normalizeDescriptionHtml, sanitizeSheetForPrompt, stripFiscalMlAttrs } from "@/lib/ai-copy";

describe("sanitizeSheetForPrompt", () => {
  it("remove chaves de codigo/SKU do dump enviado a IA", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Furadeira XPTO",
      Codigo: "SKU-ABC-123",
      SKU: "SKU-ABC-123",
      "Código SKU": "SKU-ABC-123",
      RowId: "row_5_SKU-ABC-123",
      CodigoPai: "PAI-9",
      ParentSku: "PAI-9",
      Referencia: "REF-77",
    });
    expect(out).toEqual({ Nome: "Furadeira XPTO" });
    // Garantia dura: nenhum valor de codigo sobrou
    expect(JSON.stringify(out)).not.toContain("SKU-ABC-123");
    expect(JSON.stringify(out)).not.toContain("PAI-9");
    expect(JSON.stringify(out)).not.toContain("REF-77");
  });

  it("mantem a remocao de link, custo e URLs (regressao)", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Produto",
      LinkAnuncio: "https://x/y",
      Custo: "10,00",
      Foto: "https://cdn/img.png",
      Marca: "ACME",
    });
    expect(out).toEqual({ Nome: "Produto", Marca: "ACME" });
  });

  it("preserva campos legitimos (nao remove alem do necessario)", () => {
    const out = sanitizeSheetForPrompt({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
    expect(out).toEqual({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
  });
});

// Regra do dono (2026-09-01): peso/medida de planilha e de EMBALAGEM pra frete,
// nao do produto - nunca chega a IA. NCM e codigo de barras nunca aparecem,
// independente da fonte.
describe("sanitizeSheetForPrompt - peso, medidas, NCM e codigo de barras", () => {
  it("remove peso e medidas de embalagem da planilha", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Filtro X",
      PesoLiquido: "0,400",
      PesoBruto: "0,450",
      "Peso líquido (Kg)": "0,400",
      Largura: "10",
      Altura: "12",
      Profundidade: "8",
      "Largura do Produto Embalado(cm)": "10",
      Comprimento: "20"
    });
    expect(out).toEqual({ Nome: "Filtro X" });
  });

  it("remove NCM e codigo de barras em qualquer grafia", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Filtro X",
      NCM: "8421.23.00",
      GTIN: "7891234567895",
      "GTIN/EAN (Código de Barras)": "7891234567895",
      "Código de Barras": "7891234567895",
      EAN13: "7891234567895"
    });
    expect(out).toEqual({ Nome: "Filtro X" });
    expect(JSON.stringify(out)).not.toContain("7891234567895");
    expect(JSON.stringify(out)).not.toContain("8421");
  });

  it("nao confunde campo legitimo com peso/medida (Cor, Voltagem, Material)", () => {
    const out = sanitizeSheetForPrompt({ Cor: "Azul", Voltagem: "220V", Material: "Aço" });
    expect(out).toEqual({ Cor: "Azul", Voltagem: "220V", Material: "Aço" });
  });
});

describe("stripFiscalMlAttrs", () => {
  it("tira GTIN/EAN dos atributos do ML mas mantem peso e medida", () => {
    const out = stripFiscalMlAttrs([
      { id: "GTIN", name: "Código universal de produto", value_name: "7891234567895" },
      { id: "EAN", name: "EAN", value_name: "7891234567895" },
      { id: "WEIGHT", name: "Peso", value_name: "400 g" },
      { id: "DIAMETER", name: "Diâmetro", value_name: "70 mm" }
    ]);
    expect(out).toEqual([
      { id: "WEIGHT", name: "Peso", value_name: "400 g" },
      { id: "DIAMETER", name: "Diâmetro", value_name: "70 mm" }
    ]);
  });
});

describe("normalizeDescriptionHtml - trava de NCM/codigo de barras", () => {
  it("apaga a linha de ficha tecnica com NCM ou codigo de barras", () => {
    const html = normalizeDescriptionHtml(
      "Produto bom.<br><br>Ficha Técnica:<br>Marca: ACME<br>NCM: 8421.23.00<br>GTIN: 7891234567895<br>Código de Barras: 7891234567895<br>Peso: 400 g"
    );
    expect(html).not.toContain("NCM");
    expect(html).not.toContain("7891234567895");
    expect(html).toContain("Marca: ACME");
    // Peso vindo da ficha do ML continua valendo.
    expect(html).toContain("Peso: 400 g");
  });

  it("nao apaga frase corrida que so contem um numero longo", () => {
    const html = normalizeDescriptionHtml("Compatível com o modelo 7891234567895 da linha antiga.");
    expect(html).toContain("7891234567895");
  });
});
