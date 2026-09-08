import { describe, expect, it } from "vitest";
import { selectOlistProductCandidate } from "@/lib/olist-products";

const item = (overrides: Record<string, unknown>) => ({
  id: 1,
  sku: "1153",
  tipoVariacao: "N",
  situacao: "A",
  ...overrides
});

describe("selectOlistProductCandidate", () => {
  it("ignora variacao excluida que aparece antes do produto normal ativo", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "V", situacao: "E" }), item({ id: 20 })],
      "1153",
      "N"
    );

    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("seleciona produto ativo e ignora o normal excluido", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, situacao: "E" }), item({ id: 20, situacao: "A" })],
      "1153",
      "N"
    );

    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("bloqueia dois produtos normais ativos com o mesmo SKU", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10 }), item({ id: 20 })],
      "1153",
      "N"
    );

    expect(result.kind).toBe("blocked");
    expect(result).toMatchObject({ message: expect.stringContaining("SKU duplicado no Olist") });
  });

  it("bloqueia dois produtos-pai ativos com o mesmo SKU", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "P" }), item({ id: 20, tipoVariacao: "P" })],
      "1153",
      "P"
    );

    expect(result.kind).toBe("blocked");
  });

  it("produto com variacoes escolhe somente candidato pai ativo", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "N" }), item({ id: 20, tipoVariacao: "P" })],
      "1153",
      "P"
    );

    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("produto simples escolhe somente candidato normal ativo", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "P" }), item({ id: 20, tipoVariacao: "N" })],
      "1153",
      "N"
    );

    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("bloqueia quando o SKU existe somente como variacao", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "V", situacao: "E" })],
      "1153",
      "N"
    );

    expect(result.kind).toBe("blocked");
    expect(result).toMatchObject({ message: expect.stringContaining("somente como variação") });
  });

  it("bloqueia quando o SKU existe somente em registro excluido", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, situacao: "E" })],
      "1153",
      "N"
    );

    expect(result.kind).toBe("blocked");
    expect(result).toMatchObject({ message: expect.stringContaining("produto principal ativo") });
  });

  it("retorna not_found quando a busca nao possui o SKU exato", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, sku: "OUTRO" })],
      "1153",
      "N"
    );

    expect(result).toEqual({ kind: "not_found" });
  });
});
