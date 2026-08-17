import { describe, it, expect } from "vitest";
import { productDataFromPayload } from "@/lib/ml-import";

describe("productDataFromPayload - cost", () => {
  it("grava cost a partir do Custo normalizado da planilha", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X", Custo: "12,90" } });
    expect(data.cost).toBe(12.9);
  });

  it("aceita alias custo (minusculo)", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X", custo: "8,50" } });
    expect(data.cost).toBe(8.5);
  });

  it("sem custo na planilha, fica null", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X" } });
    expect(data.cost).toBeNull();
  });
});
