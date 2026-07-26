import { beforeEach, describe, expect, it, vi } from "vitest";

const { getMlConnectionStatus, meliFetch } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn(),
  meliFetch: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ getMlConnectionStatus, meliFetch }));

import { evaluateMlPriceScenario, quoteMlPricingScenario } from "@/lib/ml-pricing-scenarios";

describe("quoteMlPricingScenario", () => {
  beforeEach(() => {
    getMlConnectionStatus.mockReset();
    meliFetch.mockReset();
  });

  it("usa sale_fee_amount e a cotacao de frete da conta para um cenario", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: [{
        listing_type_id: "gold_pro",
        sale_fee_amount: 31.5,
        sale_fee_details: { percentage_fee: 15, fixed_fee: 1.5 }
      }] })
      .mockResolvedValueOnce({ ok: true, status: 200, body: {
        coverage: { all_country: { list_cost: 18.9, currency_id: "BRL" } }
      } });

    const quote = await quoteMlPricingScenario({
      categoryId: "MLB123",
      price: 200,
      listingTypeId: "gold_pro",
      buyerFreeShipping: true,
      dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 },
      logistics: { mode: "me2", logisticType: "drop_off" }
    });

    expect(quote).toMatchObject({ saleFeeAmount: 31.5, shippingCostAmount: 18.9, quoteConfidence: "official" });
    expect(meliFetch).toHaveBeenNthCalledWith(1, "/sites/MLB/listing_prices", expect.objectContaining({
      query: expect.objectContaining({ category_id: "MLB123", price: 200, listing_type_id: "gold_pro", logistic_type: "drop_off", shipping_mode: "me2" })
    }));
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/users/123/shipping_options/free", expect.objectContaining({
      query: expect.objectContaining({ dimensions: "10x20x30,500", item_price: 200, listing_type_id: "gold_pro", free_shipping: true })
    }));
  });

  it("nao inventa custo de frete quando faltam dimensoes", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetch.mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] });

    const quote = await quoteMlPricingScenario({ categoryId: "MLB123", price: 200, listingTypeId: "gold_special", buyerFreeShipping: true, dimensions: null, logistics: { mode: "me2", logisticType: "drop_off" } });

    expect(quote.shippingCostAmount).toBeNull();
    expect(quote.quoteConfidence).toBe("partial");
    expect(quote.missingContext).toContain("dimensões");
  });

  it("explica quando a conta nao tem Mercado Envios habilitado", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] })
      .mockResolvedValueOnce({ ok: false, status: 400, body: { message: "user 123 does Not have me2 enabled" } });

    const quote = await quoteMlPricingScenario({ categoryId: "MLB123", price: 200, listingTypeId: "gold_special", buyerFreeShipping: true, dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 }, logistics: { mode: "me2", logisticType: "drop_off" } });

    expect(quote.quoteConfidence).toBe("partial");
    expect(quote.missingContext).toContain("Mercado Envios não está habilitado");
  });

  it("recalcula lucro para um preco digitado sem mudar o produto", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true, mlUserId: "123" });
    meliFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: [{ listing_type_id: "gold_special", sale_fee_amount: 20, sale_fee_details: { percentage_fee: 10, fixed_fee: 0 } }] })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { coverage: { all_country: { list_cost: 15 } } } });
    const scenario = await evaluateMlPriceScenario({ categoryId: "MLB123", listingTypeId: "gold_special", price: 200, cost: 100, taxPercent: 6, extraPercent: 2, extraFixedFee: 3, buyerFreeShipping: true, dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 }, logistics: { mode: "me2", logisticType: "drop_off" } });
    expect(scenario).toMatchObject({ netReceivable: 165, taxAmount: 12, extraFeeAmount: 7, netProfit: 46, netMarginPercent: 23 });
  });
});
