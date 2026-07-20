import { describe, it, expect } from "vitest";
import { planBlingStock } from "@/lib/bling-stock-plan";

describe("planBlingStock", () => {
  it("produto simples: saldo vai no proprio produto", () => {
    const alvos = planBlingStock({ parentBlingId: 10, parentName: "Faca", parentStock: 7, variations: [] });
    expect(alvos).toEqual([{ blingId: 10, quantidade: 7, label: "Faca" }]);
  });

  it("com variacoes: saldo vai em CADA variacao e o pai NAO recebe", () => {
    const alvos = planBlingStock({
      parentBlingId: 10,
      parentName: "Camiseta",
      parentStock: 99, // saldo do pai e ignorado: no Bling ele e a soma das variacoes
      variations: [
        { name: "Azul", sku: "C-AZ", stock: 3, blingId: 11 },
        { name: "Verde", sku: "C-VD", stock: 5, blingId: 12 }
      ]
    });
    expect(alvos).toEqual([
      { blingId: 11, quantidade: 3, label: "Azul" },
      { blingId: 12, quantidade: 5, label: "Verde" }
    ]);
    expect(alvos.map((a) => a.blingId)).not.toContain(10);
  });

  it("variacao sem id no Bling ou sem saldo na planilha e pulada", () => {
    const alvos = planBlingStock({
      parentBlingId: 10,
      parentName: "Camiseta",
      parentStock: null,
      variations: [
        { name: "Sem id", sku: "X", stock: 4, blingId: null },
        { name: "Sem saldo", sku: "Y", stock: null, blingId: 13 },
        { name: "Ok", sku: "Z", stock: 2, blingId: 14 }
      ]
    });
    expect(alvos).toEqual([{ blingId: 14, quantidade: 2, label: "Ok" }]);
  });

  it("estoque zero e um saldo valido (zera no Bling, nao e 'sem saldo')", () => {
    const alvos = planBlingStock({ parentBlingId: 10, parentName: "Faca", parentStock: 0, variations: [] });
    expect(alvos).toEqual([{ blingId: 10, quantidade: 0, label: "Faca" }]);
  });

  it("sem id do produto no Bling nao tenta aplicar saldo", () => {
    expect(planBlingStock({ parentBlingId: null, parentName: "Faca", parentStock: 5, variations: [] })).toEqual([]);
  });
});
