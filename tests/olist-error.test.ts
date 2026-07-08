import { describe, it, expect } from "vitest";
import { olistError } from "@/lib/olist-products";

describe("olistError", () => {
  it("detalhes como objetos {campo, mensagem}: monta 'campo: mensagem'", () => {
    const out = olistError({ mensagem: "Falha", detalhes: [{ campo: "sku", mensagem: "obrigatorio" }] });
    expect(out).toContain("Falha");
    expect(out).toContain("sku: obrigatorio");
    expect(out).toContain("raw:");
  });

  it("detalhes como strings sao incluidos", () => {
    const out = olistError({ mensagem: "Falha", detalhes: ["gtin invalido", "ncm invalido"] });
    expect(out).toContain("gtin invalido");
    expect(out).toContain("ncm invalido");
  });

  it("body nao-objeto retorna 'Erro do Olist.'", () => {
    expect(olistError(null)).toBe("Erro do Olist.");
    expect(olistError("texto solto")).toBe("Erro do Olist.");
    expect(olistError(undefined)).toBe("Erro do Olist.");
  });

  it("sempre anexa o raw JSON truncado", () => {
    const out = olistError({ mensagem: "Erro", codigo: 123 });
    expect(out).toContain("raw:");
    expect(out).toContain("123");
  });
});
