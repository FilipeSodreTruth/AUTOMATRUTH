import { beforeEach, describe, expect, it, vi } from "vitest";

const { quoteOfficialMlScenario } = vi.hoisted(() => ({
  quoteOfficialMlScenario: vi.fn()
}));
vi.mock("@/lib/ml-official-pricing-quote", () => ({ quoteOfficialMlScenario }));

import { receivableMlPricingMatrix } from "@/lib/ml-pricing-result-matrix";

const dimensions = { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 };

function quote(overrides: Record<string, unknown> = {}) {
  return {
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 20,
    percentageFee: 10,
    fixedFeeAmount: 0,
    shippingCostAmount: 10,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: 0,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: JSON.stringify({ source: "fixture" }),
    ...overrides
  };
}

describe("receivableMlPricingMatrix", () => {
  beforeEach(() => {
    quoteOfficialMlScenario.mockReset();
  });

  it("cota as 4 combinacoes listingType x frete e seleciona a preferida", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { listingTypeId: "gold_special" | "gold_pro"; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: input.listingTypeId === "gold_pro" ? 30 : 20
        })
    );

    const matrix = await receivableMlPricingMatrix({
      categoryId: "MLB123",
      initialPrice: 100,
      cost: 0,
      desiredNetReceivable: 70,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      dimensions,
      sellerReputation: "verde",
      selectedListingTypeId: "gold_pro",
      selectedBuyerFreeShipping: false
    });

    expect(matrix.scenarios).toHaveLength(4);
    expect(matrix.selected).toMatchObject({
      listingTypeId: "gold_pro",
      buyerFreeShipping: false
    });
    expect(matrix.selected?.netReceivable).toBeGreaterThanOrEqual(70);
  });
});
