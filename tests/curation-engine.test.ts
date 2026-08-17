import { describe, it, expect } from "vitest";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";

describe("normalizeSpreadsheetRow - Custo", () => {
  it("le a coluna Custo da planilha", () => {
    const row = normalizeSpreadsheetRow({ Nome: "Produto X", Custo: "12,90" });
    expect(row.Custo).toBe("12,90");
  });

  it("aceita os aliases custo (minusculo) e 'Custo (R$)'", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X", custo: "5,00" }).Custo).toBe("5,00");
    expect(normalizeSpreadsheetRow({ Nome: "X", "Custo (R$)": "7,00" }).Custo).toBe("7,00");
  });

  it("sem coluna de custo, fica string vazia", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X" }).Custo).toBe("");
  });
});
