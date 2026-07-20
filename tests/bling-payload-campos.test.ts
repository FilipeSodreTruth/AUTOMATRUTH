import { describe, it, expect } from "vitest";
import { buildBlingProductPayload, BLING_UNIDADE_CENTIMETRO, BLING_CONDICAO_NOVO } from "@/lib/bling-api-export";

// A planilha traz as medidas em CM ("Largura do Produto Embalado(cm)"). Sem o
// campo unidadeMedida no payload, o Bling aplicava o padrao dele e a medida
// chegava na unidade errada.
function produto(sheet: Record<string, string>, extra: Record<string, unknown> = {}) {
  return {
    relationType: "parent",
    originalName: "Caixa Organizadora",
    sku: "CX-1",
    status: "ai_generated",
    cloneParentData: false,
    shareParentDescription: false,
    rawSpreadsheetData: JSON.stringify(sheet),
    aiGenerations: [{ titleSeo: "Caixa Organizadora 30cm", descriptionHtml: "<p>x</p>" }],
    decisions: [],
    candidates: [],
    images: [],
    ...extra
  } as any;
}

const MEDIDAS = {
  "Largura do Produto Embalado(cm)": "30",
  "Altura do Produto Embalado(cm)": "20",
  "Profundidade do produto Embalado(cm)": "10"
};

describe("buildBlingProductPayload — unidade de medida", () => {
  it("manda as dimensoes em centimetros (unidadeMedida = 1)", () => {
    const payload = buildBlingProductPayload(produto(MEDIDAS));
    expect(payload.dimensoes).toEqual({
      largura: 30,
      altura: 20,
      profundidade: 10,
      unidadeMedida: BLING_UNIDADE_CENTIMETRO
    });
    expect(BLING_UNIDADE_CENTIMETRO).toBe(1); // 0=metros, 1=cm, 2=mm
  });

  it("a variacao tambem vai em centimetros", () => {
    const variacao = produto(MEDIDAS, { relationType: "variation", sku: "CX-1-A", originalName: "Caixa Organizadora - Azul" });
    const payload = buildBlingProductPayload(produto(MEDIDAS), [variacao]);
    expect(payload.variacoes?.[0].dimensoes?.unidadeMedida).toBe(BLING_UNIDADE_CENTIMETRO);
  });

  it("produto sem medidas nao ganha o objeto dimensoes", () => {
    const payload = buildBlingProductPayload(produto({}));
    expect(payload.dimensoes).toBeUndefined();
  });
});

describe("buildBlingProductPayload — condicao", () => {
  it("todo produto sai como NOVO (condicao = 1)", () => {
    const payload = buildBlingProductPayload(produto({}));
    expect(payload.condicao).toBe(BLING_CONDICAO_NOVO);
    expect(BLING_CONDICAO_NOVO).toBe(1); // 0=nao especificado, 1=novo, 2=usado
  });

  it("a variacao tambem sai como NOVO", () => {
    const variacao = produto({}, { relationType: "variation", sku: "CX-1-A", originalName: "Caixa Organizadora - Azul" });
    const payload = buildBlingProductPayload(produto({}), [variacao]);
    expect(payload.variacoes?.[0].condicao).toBe(BLING_CONDICAO_NOVO);
  });

  it("vale tambem pro produto sem descricao (REVISAR)", () => {
    const semTexto = produto({}, { aiGenerations: [] });
    const payload = buildBlingProductPayload(semTexto);
    expect(payload.nome).toMatch(/^REVISAR - /);
    expect(payload.condicao).toBe(BLING_CONDICAO_NOVO);
  });
});
