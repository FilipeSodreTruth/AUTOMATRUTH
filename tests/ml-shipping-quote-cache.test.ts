import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { pricingListingScenario: { findMany } }
}));

import { findRecentShippingQuotes, pinnedShippingKey } from "@/lib/ml-shipping-quote-cache";

const dimensions = { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 };

function scenario(overrides: Record<string, unknown> = {}) {
  return {
    listingTypeId: "gold_pro",
    buyerShippingStatus: "paid_by_buyer",
    shippingCostAmount: 15,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: null,
    mandatoryFreeShipping: false,
    quoteMetadata: JSON.stringify({ request: { dimensions, price: 169 } }),
    ...overrides
  };
}

beforeEach(() => {
  findMany.mockReset();
});

describe("findRecentShippingQuotes", () => {
  it("reaproveita a cotacao quando as dimensoes batem exatamente", async () => {
    findMany.mockResolvedValue([scenario()]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.get(pinnedShippingKey("gold_pro", false))).toEqual({
      quotedPrice: 169,
      shippingCostAmount: 15,
      billableWeightG: 500,
      shippingDiscountRate: 0,
      shippingDiscountType: "none",
      shippingPromotedAmount: null,
      mandatoryFreeShipping: false
    });
  });

  it("ignora quando qualquer dimensao mudou", async () => {
    findMany.mockResolvedValue([
      scenario({ quoteMetadata: JSON.stringify({ request: { dimensions: { ...dimensions, weightG: 600 } } }) })
    ]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.size).toBe(0);
  });

  it("ignora cenario sem dimensoes no metadata", async () => {
    findMany.mockResolvedValue([scenario({ quoteMetadata: "{}" })]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.size).toBe(0);
  });

  it("ignora cenario sem o preco cotado no metadata", async () => {
    findMany.mockResolvedValue([
      scenario({ quoteMetadata: JSON.stringify({ request: { dimensions } }) })
    ]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.size).toBe(0);
  });

  it("ignora cenario com custo ou peso faturavel ausente", async () => {
    findMany.mockResolvedValue([scenario({ shippingCostAmount: null })]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.size).toBe(0);
  });

  it("mantem uma cotacao por combinacao tipo de anuncio x frete, priorizando a mais recente", async () => {
    findMany.mockResolvedValue([
      scenario({ listingTypeId: "gold_pro", buyerShippingStatus: "paid_by_buyer", shippingCostAmount: 15 }),
      scenario({ listingTypeId: "gold_pro", buyerShippingStatus: "paid_by_buyer", shippingCostAmount: 999 }),
      scenario({ listingTypeId: "gold_pro", buyerShippingStatus: "free", shippingCostAmount: 20 }),
      scenario({ listingTypeId: "gold_special", buyerShippingStatus: "paid_by_buyer", shippingCostAmount: 7 })
    ]);

    const found = await findRecentShippingQuotes("product-1", dimensions);

    expect(found.size).toBe(3);
    expect(found.get(pinnedShippingKey("gold_pro", false))?.shippingCostAmount).toBe(15);
    expect(found.get(pinnedShippingKey("gold_pro", true))?.shippingCostAmount).toBe(20);
    expect(found.get(pinnedShippingKey("gold_special", false))?.shippingCostAmount).toBe(7);
    expect(found.has(pinnedShippingKey("gold_special", true))).toBe(false);
  });

  it("consulta apenas cenarios oficiais das ultimas 24h deste produto", async () => {
    findMany.mockResolvedValue([]);
    const before = Date.now();

    await findRecentShippingQuotes("product-1", dimensions);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        pricingProductResult: { productReviewId: "product-1" },
        quoteConfidence: "official",
        quotedAt: { gte: expect.any(Date) }
      }),
      orderBy: { quotedAt: "desc" }
    }));
    const gte = findMany.mock.calls[0][0].where.quotedAt.gte as Date;
    const deltaMs = before - gte.getTime();
    expect(deltaMs).toBeGreaterThan(24 * 60 * 60 * 1000 - 1000);
    expect(deltaMs).toBeLessThan(24 * 60 * 60 * 1000 + 5000);
  });
});
