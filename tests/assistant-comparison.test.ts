import { describe, it, expect } from "vitest";
import { compareRow, comparisonCsv } from "../lib/assistant/comparison";
const p = (id: string, sku: string, gtin: string | null = null) => ({
  id,
  source: "bling" as const,
  sku,
  gtin,
  name: "Produto",
});
const lookup =
  (products: any[], complete = true) =>
  async () => ({ products, complete, checkedAt: "2026-10-29T00:00:00Z" });
const row = { row: 2, sku: "001a", gtin: "", name: "Produto" };
describe("comparison", () => {
  it("preserves zeros and case-sensitive SKU", async () => {
    expect((await compareRow(row, lookup([p("1", "001A")]))).status).toBe(
      "ausente",
    );
    expect((await compareRow(row, lookup([p("1", "001a")]))).status).toBe(
      "encontrado",
    );
  });
  it("finds alternate GTIN when SKU misses", async () => {
    expect(
      (
        await compareRow({ ...row, gtin: "7891234567895" }, async (q) => ({
          products: q.gtin ? [p("1", "other", "7891234567895")] : [],
          complete: true,
          checkedAt: "now",
        }))
      ).status,
    ).toBe("encontrado");
  });
  it("detects conflict and ambiguity", async () => {
    expect(
      (
        await compareRow(
          { ...row, gtin: "7891234567895" },
          lookup([p("1", "001a"), p("2", "other", "7891234567895")]),
        )
      ).status,
    ).toBe("conflito");
    expect(
      (await compareRow(row, lookup([p("1", "001a"), p("2", "001a")]))).status,
    ).toBe("ambiguo");
  });
  it("never declares absence after failures or incomplete reads", async () => {
    expect((await compareRow(row, lookup([], false))).status).toBe(
      "nao_verificado",
    );
    expect(
      (
        await compareRow(row, async () => {
          throw Error("offline");
        })
      ).status,
    ).toBe("nao_verificado");
  });
  it("flags stored GTIN disagreement even when requested GTIN has no match", async () => {
    expect(
      (
        await compareRow(
          { ...row, gtin: "7891234567895" },
          lookup([p("1", "001a", "1234567890128")]),
        )
      ).status,
    ).toBe("conflito");
  });
  it.each(["789.1234567895", "789 1234567895", "789-1234567895"])(
    "accepts GTIN presentation separators preserving original %s",
    async (gtin) => {
      const result = await compareRow(
        { ...row, sku: "", gtin },
        lookup([p("1", "A", "7891234567895")]),
      );
      expect(result.status).toBe("encontrado");
      expect(result.gtin).toBe(gtin);
    },
  );
  it("exports consultation source and matched identifiers", async () => {
    const result = await compareRow(
      row,
      lookup([p("product-id", "001a", "7891234567895")]),
    );
    const csv = comparisonCsv([result]);
    expect(csv).toContain("origem_consulta");
    expect(csv).toContain("identificadores_encontrados");
    expect(csv).toContain("bling");
    expect(csv).toContain("7891234567895");
    expect(csv).toContain("product-id");
  });
  it("rejects invalid identifiers and neutralizes CSV formulas", async () => {
    const result = await compareRow({ ...row, sku: "=CMD()" }, lookup([]));
    expect(result.status).toBe("identificador_invalido");
    expect(comparisonCsv([result])).toContain("'=CMD()");
  });
});
