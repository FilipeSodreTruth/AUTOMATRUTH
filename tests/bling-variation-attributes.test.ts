import { describe, expect, it } from "vitest";
import { normalizeBlingAttributes, resolveBlingAttributes, suggestBlingAttributes } from "@/lib/bling-variation-attributes";
import { buildBlingProductPayload, type ExportProduct } from "@/lib/bling-api-export";
import { buildBlingRow, BLING_COLUMNS } from "@/lib/bling-export";

describe("atributos explícitos do Bling", () => {
  it("normaliza espaços e rejeita pares incompletos ou chaves repetidas", () => {
    expect(normalizeBlingAttributes(" Cor: Branco ; Tamanho: 33 ")).toBe("Cor:Branco;Tamanho:33");
    expect(() => normalizeBlingAttributes("Branco 33")).toThrow(/formato/i);
    expect(() => normalizeBlingAttributes("Cor:")).toThrow();
    expect(() => normalizeBlingAttributes("Cor:Branco;cor:Preto")).toThrow(/repetido/i);
    expect(normalizeBlingAttributes("")).toBe("");
  });

  it("prioriza o campo separado sem alterar o nome e preserva fallback legado", () => {
    const product = { originalName: "Sapato [BRANCO] [33]", rawSpreadsheetData: JSON.stringify({ BlingVariationAttributes: "Cor:Branco;Tamanho:33" }) };
    expect(resolveBlingAttributes(product, "Sapato [BRANCO/ PRETO] [33-45]")).toBe("Cor:Branco;Tamanho:33");
    expect(product.originalName).toBe("Sapato [BRANCO] [33]");
    expect(resolveBlingAttributes({ ...product, rawSpreadsheetData: null }, "Outro")).toBe("Modelo:Sapato [BRANCO] [33]");
  });

  it("monta a variação da API com o atributo manual e o título do pai", () => {
    const parent = { originalName: "Sapato", sku: "PAI", aiGenerations: [{ titleSeo: "Sapato profissional" }], images: [], rawSpreadsheetData: null } as unknown as ExportProduct;
    const child = { ...parent, originalName: "Nome preservado", sku: "FILHO", aiGenerations: [], rawSpreadsheetData: JSON.stringify({ BlingVariationAttributes: "Cor:Branco;Tamanho:33" }) } as ExportProduct;
    const result = buildBlingProductPayload(parent, [child]);
    expect(result.variacoes?.[0].variacao.nome).toBe("Cor:Branco;Tamanho:33");
    expect(result.variacoes?.[0].nome).toBe("Sapato profissional");
    expect(buildBlingRow({ ...child, relationType: "variation", decisions: [], candidates: [] })[BLING_COLUMNS.indexOf("Descrição")]).toBe("Cor:Branco;Tamanho:33");
  });

  it("sugere apenas atributos explícitos e reconhece tamanhos sem chamar tudo de cor", () => {
    expect(suggestBlingAttributes("SAPATO [BRANCO] [33] - PAR")).toBe("Cor:Branco;Tamanho:33");
    expect(suggestBlingAttributes("LUVA [P] - PAR")).toBe("Tamanho:P");
    expect(suggestBlingAttributes("OCULOS [FUME]")).toBe("Cor:Fumê");
    expect(suggestBlingAttributes("CAMISETA [CINZA MESCLA] [GG]")).toBe("Cor:Cinza Mescla;Tamanho:GG");
    expect(suggestBlingAttributes("LUVA [NATURAL]")).toBe("Cor:Natural");
    expect(suggestBlingAttributes("Produto [modelo desconhecido]")).toBeNull();
    expect(suggestBlingAttributes("Produto [BRANCO/ PRETO] [33-45]")).toBeNull();
    expect(suggestBlingAttributes("Produto sem atributos")).toBeNull();
  });
});
