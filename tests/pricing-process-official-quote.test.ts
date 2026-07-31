import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  calculatePricingForRow,
  getSetting,
  pricingProductResultCreate,
  pricingRunUpdate,
  trackedProductUpsert
} = vi.hoisted(() => ({
  calculatePricingForRow: vi.fn(),
  getSetting: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  trackedProductUpsert: vi.fn()
}));

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(async () => ({ id: "user-1", role: "operador" })),
  isCliente: (user: any) => user?.role === "cliente"
}));
vi.mock("@/lib/pricing-engine", () => ({ calculatePricingForRow }));
vi.mock("@/lib/webhooks", () => ({ getSetting }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingProductResult: { create: pricingProductResultCreate },
    pricingRun: { update: pricingRunUpdate },
    trackedProduct: { upsert: trackedProductUpsert },
    priceSnapshot: { createMany: vi.fn() }
  }
}));

import { POST } from "@/app/api/pricing/process/route";

const officialScenario = {
  listingTypeId: "gold_special",
  suggestedPrice: 100,
  saleFeeAmount: 12,
  percentageFee: 12,
  fixedFeeAmount: 0,
  shippingCostAmount: 7.6,
  buyerFreeShipping: false,
  mandatoryFreeShipping: false,
  quoteConfidence: "official",
  quoteSource: "official_api_cache",
  quotedAt: "2026-07-26T12:00:00.000Z",
  billableWeightG: 761,
  shippingDiscountRate: 0.2,
  shippingDiscountType: "none",
  shippingPromotedAmount: 9.5,
  quoteMetadata: "{\"request\":{}}",
  missingContext: null,
  taxAmount: 0,
  extraFeeAmount: 0,
  netReceivable: 80.4,
  netProfit: 30.4,
  netMarginPercent: 30.4
};

function result(overrides: Record<string, unknown> = {}) {
  return {
    productName: "Produto",
    categoryId: "MLB123",
    cost: 50,
    currentPrice: null,
    suggestedPrice: 100,
    competitorAverage: null,
    competitorMin: null,
    competitorMax: null,
    competitorCount: 0,
    marketplaceFeePercent: 12,
    marketplaceFeeAmount: 12,
    fixedFeeAmount: 0,
    shippingCostAmount: 7.6,
    buyerFreeShipping: false,
    taxPercent: 0,
    extraFixedFee: 0,
    extraPercent: 0,
    desiredMarginPercent: 20,
    differenceAmount: null,
    differencePercent: null,
    competitivenessStatus: "Sem concorrentes",
    listingTypeId: "gold_special",
    rawInput: "{}",
    rawMarketplaceFee: null,
    competitors: [],
    scenarios: [officialScenario],
    status: "ok",
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getSetting.mockResolvedValue({ pricingWebhookUrl: null });
  pricingProductResultCreate.mockResolvedValue({ id: "result1" });
  pricingRunUpdate.mockResolvedValue({});
  trackedProductUpsert.mockResolvedValue({ id: "tracked1" });
});

describe("POST /api/pricing/process", () => {
  it("persiste e devolve o snapshot oficial com reputacao e condicao de frete exatas", async () => {
    calculatePricingForRow.mockResolvedValue(result());

    const response = await POST(new Request("http://localhost/api/pricing/process", {
      method: "POST",
      body: JSON.stringify({
        runId: "run1",
        row: { "Nome do Produto": "Produto", "Reputação vendedor": "Amarela" },
        packageDefaults: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 761 }
      })
    }));
    const body = await response.json();

    expect(calculatePricingForRow).toHaveBeenCalledWith(
      expect.any(Object),
      null,
      undefined,
      { packageDefaults: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 761 } }
    );
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        scenarios: {
          create: [expect.objectContaining({
            listingTypeId: "gold_special",
            buyerShippingStatus: "paid_by_buyer",
            sellerReputation: "amarelo",
            mandatoryFreeShipping: false,
            quoteSource: "official_api_cache",
            quotedAt: new Date("2026-07-26T12:00:00.000Z"),
            billableWeightG: 761,
            quoteConfidence: "official"
          })]
        }
      })
    }));
    expect(body.result.scenarios[0]).toMatchObject({
      sellerReputation: "amarelo",
      buyerShippingStatus: "paid_by_buyer",
      quoteSource: "official_api_cache",
      billableWeightG: 761,
      quoteConfidence: "official",
      mandatoryFreeShipping: false,
      quotedAt: "2026-07-26T12:00:00.000Z"
    });
  });

  it("persiste indisponibilidade sem inventar custo ou margem", async () => {
    const unavailable = {
      ...officialScenario,
      suggestedPrice: null,
      saleFeeAmount: null,
      percentageFee: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      billableWeightG: null,
      quoteConfidence: "unavailable",
      missingContext: "dimensões do produto ausentes",
      taxAmount: null,
      extraFeeAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    };
    calculatePricingForRow.mockResolvedValue(result({
      suggestedPrice: null,
      marketplaceFeePercent: null,
      marketplaceFeeAmount: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      scenarios: [unavailable],
      error: "dimensões do produto ausentes",
      status: "error"
    }));

    const response = await POST(new Request("http://localhost/api/pricing/process", {
      method: "POST",
      body: JSON.stringify({ runId: "run1", row: { "Nome do Produto": "Produto" } })
    }));
    const body = await response.json();
    const persisted = pricingProductResultCreate.mock.calls[0][0].data;

    expect(persisted).toMatchObject({
      suggestedPrice: null,
      shippingCostAmount: null,
      marketplaceFeeAmount: null,
      status: "error",
      error: "dimensões do produto ausentes"
    });
    expect(persisted.scenarios.create[0]).toMatchObject({
      suggestedPrice: null,
      shippingCostAmount: null,
      netProfit: null,
      netMarginPercent: null,
      quoteConfidence: "unavailable",
      missingContext: "dimensões do produto ausentes"
    });
    expect(body.ok).toBe(false);
    expect(body.result.scenarios[0]).toMatchObject({
      shippingCostAmount: null,
      netProfit: null,
      netMarginPercent: null,
      quoteConfidence: "unavailable"
    });
  });
});
