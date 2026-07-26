import { describe, expect, it } from "vitest";

import { lookupShippingCost } from "@/lib/shipping-tables";

describe("lookupShippingCost", () => {
  it("aplica o teto de metade do preco para itens abaixo de R$19", () => {
    expect(lookupShippingCost(0.3, 10, "verde")).toBe(5);
  });

  it("mantem a matriz por faixa de peso e preco para o custo do vendedor", () => {
    expect(lookupShippingCost(0.3, 50, "verde")).toBe(7.75);
    expect(lookupShippingCost(1, 200, "verde")).toBe(23.65);
  });
});
