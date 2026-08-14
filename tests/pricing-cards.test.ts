import { describe, expect, it } from "vitest";
import { buildPricingCardItems, parseBrazilianCost } from "@/lib/pricing-cards";

describe("buildPricingCardItems", () => {
  const products = [
    { id: "p1", sku: "SKU1", name: "Produto 1", cost: 10, defaultPrice: null, thumbnail: null },
    { id: "p2", sku: "SKU2", name: "Produto 2", cost: 20, defaultPrice: null, thumbnail: null }
  ];

  it("marca como aguardando quando nao ha resultado decidido pro produto", () => {
    const items = buildPricingCardItems(products, []);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "aguardando", product: products[1] }
    ]);
  });

  it("marca como decidido quando existe resultado com productReviewId casando", () => {
    const result = { id: "r1", productReviewId: "p2" };
    const items = buildPricingCardItems(products, [result]);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "decidido", result }
    ]);
  });

  it("ignora resultado sem productReviewId (produto continua aguardando)", () => {
    const result = { id: "r1", productReviewId: null };
    const items = buildPricingCardItems(products, [result]);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "aguardando", product: products[1] }
    ]);
  });

  it("assume que o chamador ja resolveu 'qual e o mais recente' - so faz o merge", () => {
    const antigo = { id: "r-antigo", productReviewId: "p1" };
    const recente = { id: "r-recente", productReviewId: "p1" };
    const items = buildPricingCardItems(products, [antigo, recente]);
    expect(items[0]).toEqual({ kind: "decidido", result: recente });
  });
});

describe("parseBrazilianCost", () => {
  it("converte formato brasileiro com virgula decimal", () => {
    expect(parseBrazilianCost("1.234,56")).toBe(1234.56);
  });

  it("aceita ponto decimal direto", () => {
    expect(parseBrazilianCost("42.5")).toBe(42.5);
  });

  it("retorna null pra texto vazio ou invalido", () => {
    expect(parseBrazilianCost("")).toBeNull();
    expect(parseBrazilianCost("abc")).toBeNull();
  });
});
