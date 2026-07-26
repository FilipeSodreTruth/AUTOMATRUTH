import { beforeEach, describe, expect, it, vi } from "vitest";

const { getMlConnectionStatus, meliFetchCached } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn(),
  meliFetchCached: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ getMlConnectionStatus, meliFetchCached }));

import { calculateMlPricingScenario, evaluateMlPriceScenario, evaluateMlPriceScenarios, quoteMlPricingScenario } from "@/lib/ml-pricing-scenarios";

describe("quoteMlPricingScenario", () => {
  beforeEach(() => {
    getMlConnectionStatus.mockReset();
    meliFetchCached.mockReset();
  });

  it("usa sale_fee_amount e a tabela geral de frete para um cenario", async () => {
    meliFetchCached
      .mockResolvedValueOnce({ ok: true, status: 200, body: [{
        listing_type_id: "gold_pro",
        sale_fee_amount: 31.5,
        sale_fee_details: { percentage_fee: 15, fixed_fee: 1.5 }
      }] });

    const quote = await quoteMlPricingScenario({
      categoryId: "MLB123",
      price: 200,
      listingTypeId: "gold_pro",
      buyerFreeShipping: true,
      dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 },
      logistics: { mode: "me2", logisticType: "drop_off" }
    });

    expect(quote).toMatchObject({ saleFeeAmount: 31.5, shippingCostAmount: 23.65, quoteConfidence: "table" });
    expect(meliFetchCached).toHaveBeenNthCalledWith(1, "/sites/MLB/listing_prices", expect.objectContaining({
      query: expect.objectContaining({ category_id: "MLB123", price: 200, logistic_type: "drop_off", shipping_mode: "me2" })
    }), expect.any(Number));
  });

  it("nao inventa custo de frete quando faltam dimensoes", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetchCached.mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] });

    const quote = await quoteMlPricingScenario({ categoryId: "MLB123", price: 200, listingTypeId: "gold_special", buyerFreeShipping: true, dimensions: null, logistics: { mode: "me2", logisticType: "drop_off" } });

    expect(quote.shippingCostAmount).toBeNull();
    expect(quote.quoteConfidence).toBe("partial");
    expect(quote.missingContext).toContain("dimensões");
  });

  it("mantem o custo de envio do vendedor mesmo quando o comprador paga o frete", async () => {
    meliFetchCached.mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] });

    const quote = await quoteMlPricingScenario({ categoryId: "MLB123", price: 50, listingTypeId: "gold_special", buyerFreeShipping: false, dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 }, logistics: { mode: "me2", logisticType: "drop_off" } });

    expect(quote).toMatchObject({ shippingCostAmount: 7.85, quoteConfidence: "table" });
  });

  it("recalcula lucro para um preco digitado sem mudar o produto", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetchCached.mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] });
    const scenario = await evaluateMlPriceScenario({ categoryId: "MLB123", listingTypeId: "gold_special", price: 200, cost: 100, taxPercent: 6, extraPercent: 2, extraFixedFee: 3, buyerFreeShipping: true, dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 }, logistics: { mode: "me2", logisticType: "drop_off" } });
    expect(scenario).toMatchObject({ netReceivable: 157.45, taxAmount: 12, extraFeeAmount: 7, netProfit: 38.45, netMarginPercent: 19.23 });
  });

  it("cota Classico e Premium com uma unica consulta de tabela de comissao", async () => {
    meliFetchCached.mockResolvedValueOnce({ ok: true, status: 200, body: [
      { listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } },
      { listing_type_id: "gold_pro", sale_fee_amount: 30, sale_fee_details: { percentage_fee: 15, fixed_fee: 0 } }
    ] });

    const scenarios = await evaluateMlPriceScenarios({ categoryId: "MLB123", price: 200, cost: 100, taxPercent: 0, extraPercent: 0, extraFixedFee: 0, buyerFreeShipping: true, dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 }, logistics: { mode: "me2", logisticType: "drop_off" } });

    expect(scenarios).toHaveLength(2);
    expect(scenarios.map((scenario) => scenario.netProfit)).toEqual([57.45, 47.45]);
    expect(meliFetchCached).toHaveBeenCalledTimes(1);
  });

  it("nao devolve preco recomendado abaixo da margem alvo", async () => {
    meliFetchCached.mockResolvedValue({ ok: true, status: 200, body: [{
      listing_type_id: "gold_special",
      sale_fee_amount: 1.67,
      sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
    }] });

    const scenario = await calculateMlPricingScenario({
      categoryId: "MLB123",
      listingTypeId: "gold_special",
      initialPrice: 14.51,
      cost: 6.96,
      desiredMarginPercent: 20,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      freeShippingPreference: "automatic",
      dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 },
      logistics: { mode: "me2", logisticType: "drop_off" }
    });

    expect(scenario, JSON.stringify(scenario)).toMatchObject({ quoteConfidence: "table", missingContext: null });
    expect(scenario.suggestedPrice).not.toBeNull();
    expect(scenario.suggestedPrice!).toBeGreaterThan(14.51);
    expect(scenario.netMarginPercent!).toBeGreaterThanOrEqual(20);
  });
});
