import { it, expect } from "vitest";
import { visiblePrice, pricingFields } from "@/lib/portal-pricing";

const row = { market: "mercado_livre", type: "gold_special", approved: true, price: 35.1,
  margin: 10, profit: 3.51, cost: 14.6, fees: 8, shipping: 0, tax: 2, target: 10 };
it("oculta dados e simulações sem autorização", () => {
  expect(visiblePrice(row, [])).toBeNull();
  expect(visiblePrice({...row, approved:false}, ["price"])).toBeNull();
  expect(visiblePrice(row, ["price","margin"])).toEqual({
    market: row.market, type: row.type, approved: true, price: 35.1, margin: 10
  });
});
it("preserva zero e valores negativos sem expor campos desconhecidos", () => {
  const raw = {...row, profit:-1, secret:"private"};
  expect(visiblePrice(raw, pricingFields)).toEqual({...row, profit:-1});
});
