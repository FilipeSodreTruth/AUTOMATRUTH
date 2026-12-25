import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { meliFetch } = vi.hoisted(() => ({
  meliFetch: vi.fn()
}));

vi.mock("@/lib/meli-client", () => ({
  meliFetch
}));

import {
  clearOfficialMlQuoteCache,
  quoteOfficialMlScenario
} from "@/lib/ml-official-pricing-quote";

const baseInput = {
  categoryId: "MLB58500",
  price: 35.9,
  listingTypeId: "gold_special" as const,
  buyerFreeShipping: false,
  dimensions: { heightCm: 10, widthCm: 10, lengthCm: 10, weightG: 500 },
  sellerReputation: "amarelo" as const
};

function shippingResponse(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 200,
    body: {
      coverage: {
        all_country: {
          list_cost: 7.6,
          billable_weight: 500,
          currency_id: "BRL",
          discount: {
            rate: 0.2,
            type: "none",
            promoted_amount: 15.9
          },
          ...overrides
        }
      }
    }
  };
}

function feeResponse() {
  return {
    ok: true,
    status: 200,
    body: [
      {
        listing_type_id: "gold_special",
        sale_fee_amount: 4.31,
        sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
      }
    ]
  };
}

describe("quoteOfficialMlScenario", () => {
  beforeEach(() => {
    clearOfficialMlQuoteCache();
    meliFetch.mockReset();
    process.env.ML_QUOTE_USER_ID = "23825292";
    process.env.ML_PRICING_QUOTE_TTL_MS = "300000";
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.ML_QUOTE_USER_ID;
    delete process.env.ML_PRICING_QUOTE_TTL_MS;
    delete process.env.ML_CLIENT_SECRET;
  });

  it("envia reputacao e contexto neutro sem ler o perfil da credencial", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    const result = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenNthCalledWith(1, "/users/23825292/shipping_options/free", {
      query: expect.objectContaining({
        dimensions: "10x10x10,500",
        item_price: 35.9,
        category_id: "MLB58500",
        listing_type_id: "gold_special",
        mode: "me2",
        logistic_type: "drop_off",
        verbose: true,
        free_shipping: false,
        reputation: "yellow",
        seller_status: "normal",
        seller_type: "normal"
      })
    });
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/sites/MLB/listing_prices", {
      query: expect.objectContaining({
        category_id: "MLB58500",
        price: 35.9,
        listing_type_id: "gold_special",
        billable_weight: 500,
        logistic_type: "drop_off",
        shipping_mode: "me2"
      })
    });
    expect(result).toMatchObject({
      saleFeeAmount: 4.31,
      percentageFee: 12,
      fixedFeeAmount: 0,
      shippingCostAmount: 7.6,
      billableWeightG: 500,
      quoteSource: "official_api"
    });
  });

  it("aceita a cotacao unica retornada como objeto por listing_prices", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          listing_type_id: "gold_special",
          sale_fee_amount: 4.31,
          sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
        }
      });

    const result = await quoteOfficialMlScenario(baseInput);

    expect(result).toMatchObject({
      saleFeeAmount: 4.31,
      percentageFee: 12,
      fixedFeeAmount: 0,
      missingContext: null
    });
  });

  it("usa o list_cost final nos dois estados e preserva o valor base como metadata", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({
        list_cost: 13.25,
        discount: {
          rate: 0.5,
          type: "optional",
          promoted_amount: 26.5
        }
      }))
      .mockResolvedValueOnce(feeResponse())
      .mockResolvedValueOnce(shippingResponse({
        list_cost: 7.85,
        discount: {
          rate: 0.3,
          type: "none",
          promoted_amount: 11.21
        }
      }))
      .mockResolvedValueOnce(feeResponse());

    const freeQuote = await quoteOfficialMlScenario({
      ...baseInput,
      buyerFreeShipping: true
    });
    const paidQuote = await quoteOfficialMlScenario(baseInput);

    expect(freeQuote).toMatchObject({
      shippingCostAmount: 13.25,
      shippingPromotedAmount: 26.5,
      shippingDiscountRate: 0.5,
      shippingDiscountType: "optional"
    });
    expect(paidQuote).toMatchObject({
      shippingCostAmount: 7.85,
      shippingPromotedAmount: 11.21,
      shippingDiscountRate: 0.3,
      shippingDiscountType: "none"
    });
  });

  it("usa o custo de lista no frete gratis quando nao existe valor promovido", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({
        discount: { rate: null, type: "none" }
      }))
      .mockResolvedValueOnce(feeResponse());

    const freeQuote = await quoteOfficialMlScenario({
      ...baseInput,
      buyerFreeShipping: true
    });

    expect(freeQuote).toMatchObject({
      shippingCostAmount: 7.6,
      shippingPromotedAmount: null,
      saleFeeAmount: 4.31,
      missingContext: null
    });
    expect(meliFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ discount: { rate: 0.2, type: "mandatory", promoted_amount: 15.9 } }],
    [{ mandatory_free_shipping: true }]
  ])("marca frete gratis obrigatorio pela resposta oficial %#", async (shippingOverrides) => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse(shippingOverrides))
      .mockResolvedValueOnce(feeResponse());

    const mandatoryQuote = await quoteOfficialMlScenario(baseInput);

    expect(mandatoryQuote.mandatoryFreeShipping).toBe(true);
  });

  it("distingue o benefício do comprador e o desconto da exigência explícita de frete grátis", async () => {
    meliFetch.mockResolvedValueOnce(shippingResponse({
      free_shipping_by_meli: true, discount: { type: "mandatory", rate: 0.3 }, list_cost: 6.95
    })).mockResolvedValueOnce(feeResponse());
    expect(await quoteOfficialMlScenario({...baseInput,price:45})).toMatchObject({
      explicitMandatoryFreeShipping:false,freeShippingByMeli:true,shippingCostAmount:6.95
    });
  });

  it("reutiliza cotacoes identicas dentro do TTL", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    await quoteOfficialMlScenario(baseInput);
    const secondEqualRequest = await quoteOfficialMlScenario(baseInput);

    expect(secondEqualRequest.quoteSource).toBe("official_api_cache");
    expect(meliFetch).toHaveBeenCalledTimes(2);
  });

  it("pula shipping_options/free quando ha uma cotacao de frete fixada (memoria de 24h)", async () => {
    meliFetch.mockResolvedValueOnce(feeResponse());

    const result = await quoteOfficialMlScenario({
      ...baseInput,
      pinnedShipping: {
        shippingCostAmount: 9.99,
        billableWeightG: 700,
        shippingDiscountRate: 0,
        shippingDiscountType: "none",
        shippingPromotedAmount: null,
        mandatoryFreeShipping: false
      }
    });

    expect(meliFetch).toHaveBeenCalledTimes(1);
    expect(meliFetch).toHaveBeenCalledWith("/sites/MLB/listing_prices", expect.objectContaining({
      query: expect.objectContaining({ billable_weight: 700 })
    }));
    expect(result).toMatchObject({
      shippingCostAmount: 9.99,
      billableWeightG: 700,
      saleFeeAmount: 4.31,
      missingContext: null
    });
  });

  it("usa o TTL padrao quando a configuracao e invalida", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-26T12:00:00.000Z"));
    process.env.ML_PRICING_QUOTE_TTL_MS = "abc";
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse())
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    await quoteOfficialMlScenario(baseInput);
    vi.advanceTimersByTime(300001);
    await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(4);
  });

  it("informa o endpoint indisponivel sem cotar com peso fisico inventado", async () => {
    meliFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      body: { message: "service unavailable" }
    });

    const unavailable = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(1);
    expect(unavailable.saleFeeAmount).toBeNull();
    expect(unavailable.shippingCostAmount).toBeNull();
    expect(unavailable.missingContext).toContain("shipping_options/free");
  });

  it("inclui a mensagem de erro do Mercado Livre no missingContext, nao so o HTTP status", async () => {
    meliFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      body: {
        message: "invalid category_id",
        error: "bad_request",
        cause: [
          { code: "shipping.free.invalid_category", description: "category does not support free shipping" }
        ]
      }
    });

    const rejected = await quoteOfficialMlScenario(baseInput);

    expect(rejected.missingContext).toContain("shipping_options/free");
    expect(rejected.missingContext).toContain("HTTP 400");
    expect(rejected.missingContext).toContain("invalid category_id");
    expect(rejected.missingContext).toContain("bad_request");
    expect(rejected.missingContext).toContain(
      "shipping.free.invalid_category: category does not support free shipping"
    );
  });

  it("cai no HTTP status puro quando o corpo de erro nao tem message, error nem cause", async () => {
    meliFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      body: {}
    });

    const rejected = await quoteOfficialMlScenario(baseInput);

    expect(rejected.missingContext).toContain("shipping_options/free: HTTP 400");
    expect(rejected.missingContext).not.toContain("(");
  });

  it("nao inventa peso faturavel nem cacheia uma resposta de envio incompleta", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({ billable_weight: null }))
      .mockResolvedValueOnce(shippingResponse({ billable_weight: null }));

    const firstUnavailable = await quoteOfficialMlScenario(baseInput);
    const secondUnavailable = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(meliFetch).not.toHaveBeenCalledWith(
      "/sites/MLB/listing_prices",
      expect.anything()
    );
    expect(firstUnavailable).toMatchObject({
      saleFeeAmount: null,
      shippingCostAmount: 7.6,
      billableWeightG: null,
      quoteSource: "official_api"
    });
    expect(firstUnavailable.missingContext).toContain("billable_weight");
    expect(secondUnavailable.missingContext).toContain("billable_weight");
    expect(secondUnavailable.quoteSource).toBe("official_api");
  });

  it.each([
    ["boolean", true],
    ["array unitario", [500]],
    ["string numerica", "500"]
  ])("rejeita billable_weight com tipo JSON %s", async (_type, billableWeight) => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({ billable_weight: billableWeight }))
      .mockResolvedValueOnce(shippingResponse({ billable_weight: billableWeight }));

    const firstUnavailable = await quoteOfficialMlScenario(baseInput);
    const secondUnavailable = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(meliFetch).not.toHaveBeenCalledWith(
      "/sites/MLB/listing_prices",
      expect.anything()
    );
    expect(firstUnavailable.billableWeightG).toBeNull();
    expect(firstUnavailable.saleFeeAmount).toBeNull();
    expect(firstUnavailable.missingContext).toContain("billable_weight");
    expect(secondUnavailable.quoteSource).toBe("official_api");
    expect(secondUnavailable.missingContext).toContain("billable_weight");
  });

  it("nao fabrica valores financeiros por coercao de tipos JSON", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({
        list_cost: true,
        discount: { rate: [0.2], type: "none", promoted_amount: "15.9" }
      }))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: [{
          listing_type_id: "gold_special",
          sale_fee_amount: "4.31",
          sale_fee_details: { percentage_fee: true, fixed_fee: [0] }
        }]
      });

    const result = await quoteOfficialMlScenario(baseInput);

    expect(result).toMatchObject({
      saleFeeAmount: null,
      percentageFee: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      shippingDiscountRate: null,
      shippingPromotedAmount: null
    });
  });

  it("refaz o envio e recupera depois de list_cost incompleto", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({ list_cost: null }))
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    const firstUnavailable = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(1);
    expect(firstUnavailable).toMatchObject({
      shippingCostAmount: null,
      saleFeeAmount: null,
      quoteSource: "official_api"
    });
    expect(firstUnavailable.missingContext).toContain("list_cost");

    const recovered = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(3);
    expect(recovered).toMatchObject({
      shippingCostAmount: 7.6,
      saleFeeAmount: 4.31,
      quoteSource: "official_api",
      missingContext: null
    });
  });

  it("refaz a comissao e recupera depois de sale_fee_amount incompleto", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: [{
          listing_type_id: "gold_special",
          sale_fee_amount: null,
          sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
        }]
      })
      .mockResolvedValueOnce(feeResponse());

    const firstUnavailable = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(firstUnavailable.saleFeeAmount).toBeNull();
    expect(firstUnavailable.missingContext ?? "").toContain("sale_fee_amount");

    const recovered = await quoteOfficialMlScenario(baseInput);

    expect(meliFetch).toHaveBeenCalledTimes(3);
    expect(recovered).toMatchObject({
      shippingCostAmount: 7.6,
      saleFeeAmount: 4.31,
      quoteSource: "official_api",
      missingContext: null
    });
  });

  it("preserva campos financeiros nulos sem converte-los em zero", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse({
        list_cost: null,
        billable_weight: null,
        discount: { rate: null, type: null, promoted_amount: null }
      }))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: [{
          listing_type_id: "gold_special",
          sale_fee_amount: null,
          sale_fee_details: { percentage_fee: null, fixed_fee: null }
        }]
      });

    const result = await quoteOfficialMlScenario(baseInput);

    expect(result).toMatchObject({
      saleFeeAmount: null,
      percentageFee: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      billableWeightG: null,
      shippingDiscountRate: null,
      shippingPromotedAmount: null
    });
    expect(result.missingContext).toContain("billable_weight");
    expect(meliFetch).toHaveBeenCalledTimes(1);
  });

  it("nao usa a comissao de outro tipo de anuncio", async () => {
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    const result = await quoteOfficialMlScenario({
      ...baseInput,
      listingTypeId: "gold_pro"
    });

    expect(result.saleFeeAmount).toBeNull();
    expect(result.missingContext).toContain("listing_prices");
  });

  it("mantem a metadata restrita a parametros e campos financeiros seguros", async () => {
    process.env.ML_CLIENT_SECRET = "segredo-que-nao-pode-vazar";
    meliFetch
      .mockResolvedValueOnce(shippingResponse())
      .mockResolvedValueOnce(feeResponse());

    const result = await quoteOfficialMlScenario(baseInput);
    const metadata = JSON.parse(result.quoteMetadata);

    expect(metadata).toMatchObject({
      request: {
        categoryId: "MLB58500",
        price: 35.9,
        listingTypeId: "gold_special",
        buyerFreeShipping: false
      },
      quote: {
        saleFeeAmount: 4.31,
        shippingCostAmount: 7.6,
        billableWeightG: 500
      }
    });
    expect(result.quoteMetadata).not.toContain("segredo-que-nao-pode-vazar");
    expect(result.quoteMetadata.toLowerCase()).not.toContain("authorization");
    expect(result.quoteMetadata.toLowerCase()).not.toContain("token");
    expect(result.quoteMetadata.toLowerCase()).not.toContain("secret");
  });
});
