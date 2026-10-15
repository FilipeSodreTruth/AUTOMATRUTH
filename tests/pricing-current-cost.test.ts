import { describe, expect, it } from "vitest";
import { currentProductCost, withCurrentProductCost, withCurrentScenarioCost } from "@/lib/pricing-current-cost";
import { toPricingDecision } from "@/lib/pricing-decision-view";

describe("custo atual na precificacao", () => {
  it("usa o cadastro atual e recalcula o lucro sem mudar o preco ou o historico", () => {
    const saved = { status: "ok", error: null, cost: 10, suggestedPrice: 100,
      marketplaceFeeAmount: 12, shippingCostAmount: 8, taxPercent: 7,
      extraFixedFee: 1, competitorAverage: null, competitorCount: 0,
      desiredMarginPercent: 15, competitivenessStatus: null, productReview: { cost: 28.25 } };
    const current = withCurrentProductCost(saved);
    expect(current.cost).toBe(28.25);
    expect(current.costChanged).toBe(true);
    expect(current.suggestedPrice).toBe(100);
    expect(toPricingDecision(current).profit).toBe(43.75);
    expect(saved.cost).toBe(10);
  });

  it.each([null, 0])("limpeza ou custo zero no cadastro prevalecem sobre o custo antigo (%s)", cost => {
    expect(currentProductCost({ cost, rawSpreadsheetData: '{}' }, 10)).toBe(cost);
  });

  it("preserva custo legado na planilha quando a coluna ainda nao foi preenchida", () => {
    expect(currentProductCost({ cost: null, rawSpreadsheetData: '{"Custo":"28,25"}' }, 10)).toBe(28.25);
    expect(currentProductCost({ cost: 0, rawSpreadsheetData: '{"Custo":25}' }, 10)).toBe(0);
  });

  it("resultado avulso mantem o custo da propria rodada", () => {
    expect(withCurrentProductCost({ cost: 10, productReview: null })).toMatchObject({ cost: 10, costChanged: false });
  });

  it("le custo BR de dados legados sem coluna de custo", () => {
    expect(currentProductCost({ rawSpreadsheetData: '{"Custo":"28,25"}' }, 10)).toBe(28.25);
    expect(currentProductCost({ rawSpreadsheetData: '{}' }, 10)).toBe(10);
  });

  it("atualiza lucro e margem dos cenarios sem alterar as taxas oficiais", () => {
    const saved = { suggestedPrice: 100, netReceivable: 80, taxAmount: 7, extraFeeAmount: 1,
      netProfit: 62, netMarginPercent: 62, shippingCostAmount: 8 };
    expect(withCurrentScenarioCost(saved, 28.25)).toEqual({ ...saved, netProfit: 43.75, netMarginPercent: 43.75 });
    expect(withCurrentScenarioCost(saved, null)).toMatchObject({ netProfit: null, netMarginPercent: null });
    expect(saved.netProfit).toBe(62);
  });
});
