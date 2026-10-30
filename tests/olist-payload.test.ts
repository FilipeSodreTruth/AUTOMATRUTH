import { describe, it, expect } from "vitest";

import { buildOlistProductPayload, gradeFromAttribute } from "@/lib/olist-api-export";
import type { ExportProduct } from "@/lib/erp-export-shared";

// Monta um ExportProduct minimo (so os campos que o builder le).
function makeProduct(overrides: Record<string, unknown> = {}): ExportProduct {
  return {
    id: "r1",
    originalName: "Produto Base",
    brand: null,
    sku: null,
    stock: null,
    price: null,
    gtin: null,
    ncm: null,
    ownImages: null,
    rawSpreadsheetData: "{}",
    aiGenerations: [],
    decisions: [],
    candidates: [],
    images: [],
    ...overrides,
  } as unknown as ExportProduct;
}

describe("gradeFromAttribute", () => {
  it("'Cor:Preto;Tamanho:P' vira 2 pares", () => {
    expect(gradeFromAttribute("Cor:Preto;Tamanho:P")).toEqual([
      { chave: "Cor", valor: "Preto" },
      { chave: "Tamanho", valor: "P" },
    ]);
  });

  it("'Cor:Preto' vira 1 par", () => {
    expect(gradeFromAttribute("Cor:Preto")).toEqual([{ chave: "Cor", valor: "Preto" }]);
  });

  it("string sem ':' cai no fallback Modelo", () => {
    expect(gradeFromAttribute("azul claro")).toEqual([{ chave: "Modelo", valor: "azul claro" }]);
  });

  it("pares malformados sao ignorados, mantendo os validos", () => {
    expect(gradeFromAttribute("Cor:Preto;;:vazio;Tamanho:")).toEqual([{ chave: "Cor", valor: "Preto" }]);
  });
});

describe("buildOlistProductPayload - produto simples", () => {
  it("descricao=titulo, tipo S, anexos externo:false, estoque.inicial, marca fora do payload", () => {
    const parent = makeProduct({
      originalName: "Camiseta Basica",
      brand: "AcmeWear",
      sku: "SKU-1",
      stock: 7,
      ownImages: JSON.stringify(["https://img/cover.jpg"]),
      aiGenerations: [{ titleSeo: "Camiseta Basica Preta", descriptionHtml: "<p>otima</p>" }],
    });
    const { payload, marcaNome } = buildOlistProductPayload(parent, []);
    expect(payload.descricao).toBe("Camiseta Basica Preta");
    expect(payload.tipo).toBe("S");
    expect(payload.grade).toBeUndefined();
    expect(payload.anexos).toEqual([{ url: "https://img/cover.jpg", externo: false }]);
    expect(payload.estoque).toEqual({ inicial: 7 });
    // Marca nao entra no payload; volta como marcaNome para o chamador resolver o id.
    expect(payload.marca).toBeUndefined();
    expect(marcaNome).toBe("AcmeWear");
  });

  it("sem titleSeo: descricao ganha prefixo 'REVISAR - '", () => {
    const parent = makeProduct({ originalName: "Item X", aiGenerations: [] });
    const { payload } = buildOlistProductPayload(parent, []);
    expect(payload.descricao).toBe("REVISAR - Item X");
  });
});

describe("buildOlistProductPayload - com variacoes", () => {
  it("declara a chave Modelo uma unica vez no pai para as variacoes de colchao", () => {
    const parent = makeProduct({ originalName: "Colchão Casal Herval Koln 138x188cm", sku: "62" });
    const children = [
      makeProduct({ originalName: "Colchão King Herval Koln 193x203cm", sku: "63" }),
      makeProduct({ originalName: "Colchão Queen Herval Koln 158x198cm", sku: "64" }),
    ];

    const { payload } = buildOlistProductPayload(parent, children);

    expect(payload.grade).toEqual(["Modelo"]);
    expect(payload.variacoes?.map((v) => v.grade)).toEqual([
      [{ chave: "Modelo", valor: "Colchão King Herval Koln 193x203cm" }],
      [{ chave: "Modelo", valor: "Colchão Queen Herval Koln 158x198cm" }],
    ]);
  });

  it("tipo V, pai sem estoque, variacoes com grade/sku/estoque.inicial e preco herdado do pai", () => {
    const parent = makeProduct({
      originalName: "Camiseta",
      sku: "PAI-1",
      stock: 99,
      price: 49.9,
      aiGenerations: [{ titleSeo: "Camiseta Legal", descriptionHtml: "<p>x</p>" }],
    });
    const child = makeProduct({
      id: "c1",
      originalName: "Cor:Preto;Tamanho:P",
      sku: "SKU-P",
      stock: 3,
      price: null, // sem preco -> herda do pai
      aiGenerations: [],
    });
    const { payload } = buildOlistProductPayload(parent, [child]);
    expect(payload.tipo).toBe("V");
    expect(payload.grade).toEqual(["Cor", "Tamanho"]);
    // Com variacoes o pai NAO leva estoque (saldo mora em cada variacao).
    expect(payload.estoque).toBeUndefined();
    expect(payload.variacoes).toHaveLength(1);
    const v = payload.variacoes![0];
    expect(v.sku).toBe("SKU-P");
    expect(v.estoque).toEqual({ inicial: 3 });
    expect(v.grade).toEqual([
      { chave: "Cor", valor: "Preto" },
      { chave: "Tamanho", valor: "P" },
    ]);
    // Preco da variacao herda do pai quando ausente.
    expect(v.precos).toEqual({ preco: 49.9 });
  });
});
