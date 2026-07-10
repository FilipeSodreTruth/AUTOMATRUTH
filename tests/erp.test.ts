import { describe, it, expect } from "vitest";
import { ERPS, normalizeErp } from "../lib/erp";

describe("normalizeErp", () => {
  it("aceita os ERPs validos", () => {
    expect(normalizeErp("bling")).toBe("bling");
    expect(normalizeErp("olist")).toBe("olist");
  });
  it("normaliza caixa/espacos", () => {
    expect(normalizeErp(" OLIST ")).toBe("olist");
  });
  it("faz fallback para bling em valor invalido/vazio/nulo", () => {
    expect(normalizeErp("xpto")).toBe("bling");
    expect(normalizeErp("")).toBe("bling");
    expect(normalizeErp(null)).toBe("bling");
    expect(normalizeErp(undefined)).toBe("bling");
  });
  it("ERPS lista os dois", () => {
    expect(ERPS).toEqual(["bling", "olist"]);
  });
});
