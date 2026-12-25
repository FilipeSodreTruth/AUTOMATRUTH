import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  approvalUpdateMany,
  resultFindUnique,
  resultUpdate,
  resultUpdateMany,
  scenarioDeleteMany,
  scenarioUpsert,
  transaction
} = vi.hoisted(() => ({
  approvalUpdateMany: vi.fn(),
  resultFindUnique: vi.fn(),
  resultUpdate: vi.fn(),
  resultUpdateMany: vi.fn(),
  scenarioDeleteMany: vi.fn(),
  scenarioUpsert: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingProductResult: {
      findUnique: resultFindUnique,
      update: resultUpdate,
      updateMany: resultUpdateMany
    },
    pricingListingScenario: {
      deleteMany: scenarioDeleteMany,
      upsert: scenarioUpsert
    },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

const { calculateMlPricingScenario, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ml-pricing-scenarios")>(
    "@/lib/ml-pricing-scenarios"
  );
  return { ...actual, calculateMlPricingScenario, evaluateMlPriceScenario };
});

const { resolveMlPricingCategory } = vi.hoisted(() => ({
  resolveMlPricingCategory: vi.fn()
}));
vi.mock("@/lib/ml-pricing-category", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ml-pricing-category")>(
    "@/lib/ml-pricing-category"
  );
  return { ...actual, resolveMlPricingCategory };
});

const { meliFetch } = vi.hoisted(() => ({ meliFetch: vi.fn() }));
vi.mock("@/lib/meli-client", () => ({ meliFetch }));

import { POST, PUT } from "@/app/api/pricing/results/[id]/category/route";
import {
  quoteMlPricingMatrix,
  toMlPricingScenarioPersistence
} from "@/lib/ml-pricing-result-matrix";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const suggestions = [
  {
    categoryId: "MLB123",
    categoryName: "Categoria sugerida",
    categoryPath: [],
    domainId: "MLB-TEST",
    domainName: "Teste"
  },
  {
    categoryId: "MLB456",
    categoryName: "Segunda categoria",
    categoryPath: [],
    domainId: null,
    domainName: null
  }
];
const result = {
  id: "result-1",
  productReviewId: "product-1",
  productName: "Produto teste",
  categoryId: "MLB999",
  categoryName: "Categoria confirmada atual",
  categoryStatus: "confirmed_manual",
  categorySuggestions: JSON.stringify(suggestions),
  categoryConfirmedAt: new Date("2026-07-27T12:00:00.000Z"),
  categoryRevision: 2,
  cost: 50,
  currentPrice: 100,
  suggestedPrice: 120,
  taxPercent: 5,
  extraPercent: 1,
  extraFixedFee: 2,
  desiredMarginPercent: 20,
  listingTypeId: "gold_special",
  rawInput: "{}",
  productReview: {
    rawSpreadsheetData: JSON.stringify({
      PesoBruto: 0.5,
      Altura: 10,
      Largura: 12,
      Comprimento: 20
    })
  },
  pricingRun: {
    projectId: "project-1",
    marketplace: "mercado_livre",
    sellerReputation: "verde",
    project
  }
};

function scenario(
  listingTypeId: "gold_special" | "gold_pro",
  buyerFreeShipping: boolean,
  patch: Record<string, unknown> = {}
) {
  const premium = listingTypeId === "gold_pro";
  return {
    listingTypeId,
    buyerFreeShipping,
    mandatoryFreeShipping: false,
    suggestedPrice: premium
      ? (buyerFreeShipping ? 135 : 130)
      : (buyerFreeShipping ? 125 : 120),
    saleFeeAmount: premium ? 20 : 14,
    percentageFee: premium ? 16 : 12,
    fixedFeeAmount: 5,
    shippingCostAmount: buyerFreeShipping ? 15 : 7,
    billableWeightG: 500,
    shippingDiscountRate: buyerFreeShipping ? 50 : 0,
    shippingDiscountType: buyerFreeShipping ? "optional" : "none",
    shippingPromotedAmount: buyerFreeShipping ? 15 : null,
    quoteSource: "official_api",
    quotedAt: "2026-07-28T12:00:00.000Z",
    quoteMetadata: JSON.stringify({ source: "official" }),
    quoteConfidence: "official",
    missingContext: null,
    taxAmount: 6,
    extraFeeAmount: 3,
    netReceivable: 90,
    netProfit: 31,
    netMarginPercent: 25,
    ...patch
  };
}

function matrixInput(
  selectedListingTypeId: "gold_special" | "gold_pro" = "gold_special"
) {
  return {
    categoryId: "MLB123",
    initialPrice: 100,
    cost: 50,
    desiredMarginPercent: 20,
    taxPercent: 5,
    extraPercent: 1,
    extraFixedFee: 2,
    dimensions: { heightCm: 10, widthCm: 12, lengthCm: 20, weightG: 500 },
    sellerReputation: "verde" as const,
    selectedListingTypeId,
    selectedBuyerFreeShipping: false
  };
}

function request(method: "POST" | "PUT", body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/results/result-1/category", {
    method,
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "result-1" }) };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  resultFindUnique.mockReset();
  resultUpdate.mockReset();
  resultUpdateMany.mockReset();
  scenarioDeleteMany.mockReset();
  scenarioUpsert.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  calculateMlPricingScenario.mockReset();
  evaluateMlPriceScenario.mockReset();
  resolveMlPricingCategory.mockReset();
  meliFetch.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  resultFindUnique.mockResolvedValue(result);
  resultUpdate.mockResolvedValue({});
  resultUpdateMany.mockResolvedValue({ count: 1 });
  scenarioDeleteMany.mockResolvedValue({ count: 0 });
  scenarioUpsert.mockImplementation(async ({ create }) => ({
    id: `${create.listingTypeId}-${create.buyerShippingStatus}`,
    ...create
  }));
  approvalUpdateMany.mockResolvedValue({ count: 1 });
  transaction.mockImplementation(async (callback) => callback({
    pricingProductResult: {
      update: resultUpdate,
      updateMany: resultUpdateMany
    },
    pricingListingScenario: {
      deleteMany: scenarioDeleteMany,
      upsert: scenarioUpsert
    },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));
  calculateMlPricingScenario.mockImplementation(async (input) =>
    scenario(input.listingTypeId, input.buyerFreeShipping) as never
  );
  resolveMlPricingCategory.mockResolvedValue({
    categoryId: "MLB123",
    categoryName: "Categoria sugerida",
    categoryStatus: "suggested",
    categorySuggestions: suggestions,
    categoryConfirmedAt: null
  });
  meliFetch.mockResolvedValue({
    ok: true,
    status: 200,
    body: { id: "MLB123", name: "Categoria oficial" }
  });
});

describe("quoteMlPricingMatrix", () => {
  it("cota exatamente as quatro combinações oficiais e seleciona o anúncio atual", async () => {
    const quoted = await quoteMlPricingMatrix(matrixInput("gold_pro"));

    expect(calculateMlPricingScenario.mock.calls.map(([input]) => [
      input.listingTypeId,
      input.buyerFreeShipping
    ])).toEqual([
      ["gold_special", false],
      ["gold_special", true],
      ["gold_pro", false],
      ["gold_pro", true]
    ]);
    expect(quoted.scenarios).toHaveLength(4);
    expect(quoted.selected).toMatchObject({
      listingTypeId: "gold_pro",
      buyerFreeShipping: false,
      suggestedPrice: 130
    });
  });

  it("omite da persistência o frete pago obrigatório e seleciona o frete grátis válido", async () => {
    calculateMlPricingScenario.mockImplementation(async (input) => {
      if (!input.buyerFreeShipping) {
        return scenario(input.listingTypeId, false, {
          mandatoryFreeShipping: true,
          suggestedPrice: null,
          quoteConfidence: "unavailable",
          missingContext: "frete grátis obrigatório"
        }) as never;
      }
      return scenario(input.listingTypeId, true, {
        mandatoryFreeShipping: true
      }) as never;
    });

    const quoted = await quoteMlPricingMatrix(matrixInput());
    const persisted = quoted.scenarios.flatMap((item) =>
      toMlPricingScenarioPersistence(item, "verde")
    );

    expect(persisted.map((item) => [
      item.listingTypeId,
      item.buyerShippingStatus
    ])).toEqual([
      ["gold_special", "free"],
      ["gold_pro", "free"]
    ]);
    expect(quoted.selected).toMatchObject({
      listingTypeId: "gold_special",
      buyerFreeShipping: true,
      suggestedPrice: 125
    });
  });

  it("seleciona o cenario de frete gratis quando essa e a preferencia da rodada", async () => {
    const quoted = await quoteMlPricingMatrix({
      ...matrixInput("gold_pro"),
      selectedBuyerFreeShipping: true
    });

    expect(quoted.selected).toMatchObject({
      listingTypeId: "gold_pro",
      buyerFreeShipping: true,
      suggestedPrice: 135
    });
  });

  it("repassa a cotacao de frete fixada da combinacao certa pro calculo do cenario", async () => {
    const pinned = {
      quotedPrice: 135,
      shippingCostAmount: 3.5,
      billableWeightG: 400,
      shippingDiscountRate: 0,
      shippingDiscountType: "none",
      shippingPromotedAmount: null,
      mandatoryFreeShipping: false
    };
    const recentShippingQuotes = new Map([
      ["gold_pro:paid_by_buyer", pinned]
    ]);

    await quoteMlPricingMatrix({
      ...matrixInput("gold_pro"),
      recentShippingQuotes
    });

    const calls = calculateMlPricingScenario.mock.calls.map(([input]) => [
      input.listingTypeId,
      input.buyerFreeShipping,
      input.pinnedShipping
    ]);
    expect(calls).toEqual([
      ["gold_special", false, undefined],
      ["gold_special", true, undefined],
      ["gold_pro", false, pinned],
      ["gold_pro", true, undefined]
    ]);
  });
});

describe("/api/pricing/results/[id]/category", () => {
  it("usa e persiste o custo atual ao recalcular a categoria", async () => {
    resultFindUnique.mockResolvedValue({ ...result, productReview: { ...result.productReview, cost: 28.25 } });
    const response = await PUT(request("PUT", { categoryId: "MLB123" }), context);
    expect(response.status).toBe(200);
    for (const [input] of calculateMlPricingScenario.mock.calls) expect(input.cost).toBe(28.25);
    expect(resultUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cost: 28.25 }) }));
    expect((await response.json()).result.cost).toBe(28.25);
  });

  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    expect((await POST(request("POST", { action: "refresh" }), context)).status)
      .toBe(401);
    expect(resultFindUnique).not.toHaveBeenCalled();
  });

  it("retorna 404 quando o resultado não existe ou não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    expect((await PUT(request("PUT", { categoryId: "MLB123" }), context)).status)
      .toBe(404);
    expect(meliFetch).not.toHaveBeenCalled();
  });

  it("retorna 422 para resultado da Shopee", async () => {
    resultFindUnique.mockResolvedValue({
      ...result,
      pricingRun: { ...result.pricingRun, marketplace: "shopee" }
    });

    expect((await PUT(request("PUT", { categoryId: "MLB123" }), context)).status)
      .toBe(422);
    expect(meliFetch).not.toHaveBeenCalled();
  });

  it("refresh salva até três sugestões sem substituir categoria confirmada nem aprovação", async () => {
    const response = await POST(
      request("POST", { action: "refresh" }),
      context
    );
    const body = await response.json();

    expect(resolveMlPricingCategory).toHaveBeenCalledWith({
      productName: "Produto teste",
      gtin: null,
      confirmedCandidate: null
    });
    expect(resultUpdate).toHaveBeenCalledWith({
      where: { id: "result-1" },
      data: { categorySuggestions: JSON.stringify(suggestions) }
    });
    expect(resultUpdate.mock.calls[0][0].data).not.toHaveProperty("categoryId");
    expect(resultUpdate.mock.calls[0][0].data).not.toHaveProperty("categoryStatus");
    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(body).toEqual({ ok: true, suggestions });
  });

  it("aceita categoria fora das sugestões armazenadas quando validada pelo Mercado Livre (busca manual)", async () => {
    meliFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: { id: "MLB777", name: "Categoria buscada manualmente" }
    });

    const response = await PUT(
      request("PUT", { categoryId: "MLB777" }),
      context
    );
    const body = await response.json();

    expect(meliFetch).toHaveBeenCalledWith("/categories/MLB777", {});
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      result: { categoryId: "MLB777", categoryName: "Categoria buscada manualmente" }
    });
  });

  it("retorna 422 quando a categoria não é validada pelo endpoint oficial", async () => {
    meliFetch.mockResolvedValue({ ok: false, status: 404, body: {} });

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );

    expect(meliFetch).toHaveBeenCalledWith("/categories/MLB123", {});
    expect(response.status).toBe(422);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("faz validação e quatro cotações antes de abrir a transação", async () => {
    const events: string[] = [];
    meliFetch.mockImplementation(async () => {
      events.push("validate");
      return {
        ok: true,
        status: 200,
        body: { id: "MLB123", name: "Categoria oficial" }
      };
    });
    calculateMlPricingScenario.mockImplementation(async (input) => {
      events.push(`quote:${input.listingTypeId}:${input.buyerFreeShipping}`);
      return scenario(input.listingTypeId, input.buyerFreeShipping) as never;
    });
    transaction.mockImplementation(async (callback) => {
      events.push("transaction");
      return callback({
        pricingProductResult: { updateMany: resultUpdateMany },
        pricingListingScenario: {
          deleteMany: scenarioDeleteMany,
          upsert: scenarioUpsert
        },
        marketplacePriceApproval: { updateMany: approvalUpdateMany }
      });
    });

    await PUT(request("PUT", { categoryId: "MLB123" }), context);

    expect(events).toEqual([
      "validate",
      "quote:gold_special:false",
      "quote:gold_special:true",
      "quote:gold_pro:false",
      "quote:gold_pro:true",
      "transaction"
    ]);
  });

  it("usa categoryRevision como concorrência otimista e retorna 409 no conflito", async () => {
    resultUpdateMany.mockResolvedValue({ count: 0 });

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );

    expect(resultUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "result-1", categoryRevision: 2 }
    }));
    expect(response.status).toBe(409);
    expect(scenarioUpsert).not.toHaveBeenCalled();
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });

  it("confirma, incrementa revisão, atualiza agregados, upserta quatro cenários e invalida aprovação ML", async () => {
    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    expect(resultUpdateMany).toHaveBeenCalledWith({
      where: { id: "result-1", categoryRevision: 2 },
      data: expect.objectContaining({
        categoryId: "MLB123",
        categoryName: "Categoria oficial",
        categoryStatus: "confirmed_manual",
        categoryConfirmedAt: expect.any(Date),
        categoryRevision: { increment: 1 },
        suggestedPrice: 120,
        marketplaceFeePercent: 12,
        marketplaceFeeAmount: 14,
        fixedFeeAmount: 5,
        shippingCostAmount: 7,
        buyerFreeShipping: false,
        listingTypeId: "gold_special",
        status: "ok",
        error: null
      })
    });
    expect(scenarioUpsert).toHaveBeenCalledTimes(4);
    expect(scenarioUpsert.mock.calls.map(([call]) => call.where))
      .toEqual([
        {
          pricingProductResultId_listingTypeId_buyerShippingStatus: {
            pricingProductResultId: "result-1",
            listingTypeId: "gold_special",
            buyerShippingStatus: "paid_by_buyer"
          }
        },
        {
          pricingProductResultId_listingTypeId_buyerShippingStatus: {
            pricingProductResultId: "result-1",
            listingTypeId: "gold_special",
            buyerShippingStatus: "free"
          }
        },
        {
          pricingProductResultId_listingTypeId_buyerShippingStatus: {
            pricingProductResultId: "result-1",
            listingTypeId: "gold_pro",
            buyerShippingStatus: "paid_by_buyer"
          }
        },
        {
          pricingProductResultId_listingTypeId_buyerShippingStatus: {
            pricingProductResultId: "result-1",
            listingTypeId: "gold_pro",
            buyerShippingStatus: "free"
          }
        }
      ]);
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        projectId: "project-1",
        productReviewId: "product-1",
        marketplace: "mercado_livre",
        status: "approved"
      },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
    expect(body).toMatchObject({
      ok: true,
      result: {
        categoryId: "MLB123",
        categoryName: "Categoria oficial",
        categoryStatus: "confirmed_manual",
        categoryRevision: 3,
        suggestedPrice: 120,
        marketplaceFeePercent: 12,
        marketplaceFeeAmount: 14,
        fixedFeeAmount: 5,
        shippingCostAmount: 7,
        buyerFreeShipping: false,
        listingTypeId: "gold_special"
      },
      approvalInvalidated: true
    });
    expect(body.result.scenarios).toHaveLength(4);
  });

  it("não confirma quando não há cenário selecionado válido", async () => {
    calculateMlPricingScenario.mockImplementation(async (input) =>
      scenario(input.listingTypeId, input.buyerFreeShipping, {
        suggestedPrice: null,
        quoteConfidence: "unavailable",
        missingContext: "cotação incompleta"
      }) as never
    );

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );

    expect(response.status).toBe(422);
    expect(transaction).not.toHaveBeenCalled();
    expect(resultUpdateMany).not.toHaveBeenCalled();
  });

  it("resultado de preço manual (desiredMarginPercent null): reconfirma categoria reavaliando o preço existente, sem convergir margem zero", async () => {
    resultFindUnique.mockResolvedValue({
      ...result,
      desiredMarginPercent: null,
      suggestedPrice: 120
    });
    evaluateMlPriceScenario.mockImplementation(async (input) =>
      scenario(input.listingTypeId, input.buyerFreeShipping, {
        suggestedPrice: input.price
      }) as never
    );

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    // Nao deve convergir preco novo a partir de margem (calculateMlPricingScenario)
    // - so reavaliar taxas/frete no preco ja existente (evaluateMlPriceScenario).
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(evaluateMlPriceScenario).toHaveBeenCalledTimes(4);
    for (const [input] of evaluateMlPriceScenario.mock.calls) {
      expect(input.price).toBe(120);
    }

    expect(response.status).toBe(200);
    // O preco persistido continua o preco manual digitado (120), nao um
    // preco de margem zero (break-even).
    expect(resultUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 120 })
    }));
    expect(body.result.suggestedPrice).toBe(120);
  });

  it("resultado de preco manual SEM custo: confirma categoria normalmente (nao trava mais em 'Resultado sem custo valido')", async () => {
    resultFindUnique.mockResolvedValue({
      ...result,
      cost: null,
      desiredMarginPercent: null,
      suggestedPrice: 120
    });
    evaluateMlPriceScenario.mockImplementation(async (input) =>
      scenario(input.listingTypeId, input.buyerFreeShipping, {
        suggestedPrice: input.price,
        netProfit: null,
        netMarginPercent: null
      }) as never
    );

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    expect(response.status).not.toBe(422);
    expect(body.error).not.toBe("Resultado sem custo válido.");
    expect(response.status).toBe(200);
    expect(body.result.suggestedPrice).toBe(120);
  });

  it("resultado de modo margem (desiredMarginPercent preenchido) SEM custo: 422 'Resultado sem custo válido.' (custo é termo real da convergência de margem, diferente do modo manual)", async () => {
    resultFindUnique.mockResolvedValue({
      ...result,
      cost: null,
      desiredMarginPercent: 20
    });

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(body.error).toBe("Resultado sem custo válido.");
    expect(transaction).not.toHaveBeenCalled();
    expect(resultUpdateMany).not.toHaveBeenCalled();
  });

  it("confirma pelo cenário grátis válido quando o pago é omitido por obrigatoriedade", async () => {
    calculateMlPricingScenario.mockImplementation(async (input) => {
      if (!input.buyerFreeShipping) {
        return scenario(input.listingTypeId, false, {
          mandatoryFreeShipping: true,
          suggestedPrice: null,
          quoteConfidence: "unavailable",
          missingContext: "frete grátis obrigatório"
        }) as never;
      }
      return scenario(input.listingTypeId, true, {
        mandatoryFreeShipping: true
      }) as never;
    });

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(resultUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        suggestedPrice: 125,
        buyerFreeShipping: true,
        listingTypeId: "gold_special"
      })
    }));
    expect(scenarioUpsert).toHaveBeenCalledTimes(2);
    expect(scenarioUpsert.mock.calls.map(([call]) =>
      call.create.buyerShippingStatus
    )).toEqual(["free", "free"]);
    expect(body.result.scenarios).toHaveLength(2);
  });
});
