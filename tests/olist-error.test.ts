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

  // Corpo VAZIO e o caso real de producao: o Tiny responde 4xx sem ErrorDTO
  // (ex.: 403 de permissao). A mensagem tem que dizer o status e o que fazer,
  // nunca o inutil "Erro do Olist. — raw:{}".
  it("403 com corpo vazio: explica permissao de escrita na conta Tiny", () => {
    const out = olistError({}, 403);
    expect(out).toContain("HTTP 403");
    expect(out).toContain("permissão de escrita");
    expect(out).toContain("conta Tiny");
    expect(out).not.toContain("raw:{}");
  });

  it("401 com corpo vazio: manda reconectar", () => {
    const out = olistError({}, 401);
    expect(out).toContain("HTTP 401");
    expect(out).toContain("Reconecte");
    expect(out).not.toContain("raw:{}");
  });

  it("status desconhecido com corpo vazio: pelo menos cita o HTTP", () => {
    expect(olistError({}, 502)).toBe("Erro do Olist (HTTP 502).");
  });

  it("corpo com mensagem + status: mantem a mensagem e anexa o HTTP", () => {
    const out = olistError({ mensagem: "GTIN invalido" }, 400);
    expect(out).toContain("GTIN invalido");
    expect(out).toContain("HTTP 400");
    expect(out).toContain("raw:");
  });

  it("sem status: comportamento antigo intacto", () => {
    expect(olistError({}, undefined)).toBe("Erro do Olist.");
  });
});
