import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn(async () => true) }));

const {
  findUnique,
  findMany,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate,
  pricingProductResultFindFirst,
  productReviewUpdate,
  pricingListingScenarioFindMany,
  transaction
} = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  // Categoria confirmada na mao numa rodada anterior - por padrao nao existe.
  pricingProductResultFindFirst: vi.fn(),
  productReviewUpdate: vi.fn(),
  pricingListingScenarioFindMany: vi.fn(),
  transaction: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique },
    productReview: { findMany, update: productReviewUpdate },
    pricingRun: { create: pricingRunCreate, update: pricingRunUpdate },
    pricingProductResult: { create: pricingProductResultCreate, findFirst: pricingProductResultFindFirst },
    pricingListingScenario: { findMany: pricingListingScenarioFindMany },
    $transaction: transaction
  }
}));

const { calculatePricingForRow } = vi.hoisted(() => ({ calculatePricingForRow: vi.fn() }));
vi.mock("@/lib/pricing-engine", () => ({ calculatePricingForRow }));

const { resolveMlPricingCategory } = vi.hoisted(() => ({ resolveMlPricingCategory: vi.fn() }));
vi.mock("@/lib/ml-pricing-category", () => ({ resolveMlPricingCategory }));

const { calculateMlPricingScenario, calculateMlPricingScenarioForReceivable, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  calculateMlPricingScenarioForReceivable: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  evaluateMlPriceScenario
}));

const { getMlConnectionStatus, meliFetch, meliFetchCached } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn(),
  meliFetch: vi.fn(),
  meliFetchCached: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({
  getMlConnectionStatus,
  meliFetch,
  meliFetchCached
}));

const { getActiveCompetitorSelections } = vi.hoisted(() => ({ getActiveCompetitorSelections: vi.fn() }));
vi.mock("@/lib/pricing-competitor-set", () => ({ getActiveCompetitorSelections }));

import { POST } from "@/app/api/projects/[id]/generate-ml-prices/route";
import { getSessionUser } from "@/lib/session";

const usuario = { id: "u1", role: "operador", email: "op@exemplo" };
const projeto = { id: "proj1", ownerId: "u1", name: "Projeto X" };
const produto = {
  id: "pr1",
  sku: "SKU1",
  gtin: null,
  originalName: "Produto 1",
  price: 100,
  rawSpreadsheetData: JSON.stringify({ Custo: 50 }),
  pricingListingTypeId: null,
  decisions: [{
    candidate: {
      mlItemId: "MLB-CONFIRMED",
      mlProductId: null
    }
  }]
};

const resultadoOk = {
  sku: "SKU1", productName: "Produto 1", categoryId: "MLB123", cost: 50, currentPrice: 100, suggestedPrice: 120,
  competitorAverage: 110, competitorMin: 100, competitorMax: 130, competitorCount: 1,
  marketplaceFeePercent: 12, marketplaceFeeAmount: 14, fixedFeeAmount: 5, shippingCostAmount: 20,
  taxPercent: 0, extraFixedFee: 0, extraPercent: 0, desiredMarginPercent: 20,
  differenceAmount: 10, differencePercent: 9, competitivenessStatus: "Acima do mercado",
  listingTypeId: "gold_special", buyerFreeShipping: true, rawInput: "{}", rawMarketplaceFee: null,
  competitors: [{ mlItemId: "MLB1", price: 110, isValidForPricing: true }], status: "ok"
};

function req(body: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/projects/proj1/generate-ml-prices", {
    method: "POST",
    body: JSON.stringify({ productReviewIds: ["pr1"], ...body })
  });
}

// A rodada roda em segundo plano (fire-and-forget) - o POST devolve o runId
// antes do processamento terminar, entao os testes precisam esperar o
// pricingRun.update final (status completed/completed_with_errors) antes de
// verificar efeitos colaterais (creates/updates feitos dentro do processRun).
async function waitForRunCompletion() {
  await vi.waitFor(() => {
    const finished = pricingRunUpdate.mock.calls.some(([args]) =>
      /^completed/.test(args?.data?.status ?? "")
    );
    if (!finished) throw new Error("rodada ainda nao terminou");
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  findUnique.mockReset();
  findMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  pricingProductResultFindFirst.mockReset();
  pricingProductResultFindFirst.mockResolvedValue(null);
  productReviewUpdate.mockReset();
  pricingListingScenarioFindMany.mockReset();
  pricingListingScenarioFindMany.mockResolvedValue([]);
  transaction.mockReset();
  transaction.mockImplementation(async (callback) => callback({
    pricingProductResult: { create: pricingProductResultCreate, findFirst: pricingProductResultFindFirst },
    productReview: { update: productReviewUpdate }
  }));
  calculatePricingForRow.mockReset();
  resolveMlPricingCategory.mockReset();
  resolveMlPricingCategory.mockResolvedValue({
    categoryId: "MLB123",
    categoryName: "Categoria oficial",
    categoryStatus: "confirmed_listing",
    categorySuggestions: [],
    categoryConfirmedAt: new Date("2026-07-28T12:00:00.000Z")
  });
  calculateMlPricingScenario.mockReset();
  calculateMlPricingScenario.mockImplementation(async (input: {
    listingTypeId: "gold_special" | "gold_pro";
    buyerFreeShipping: boolean;
  }) => ({
    listingTypeId: input.listingTypeId,
    suggestedPrice: input.listingTypeId === "gold_special"
      ? (input.buyerFreeShipping ? 125 : 120)
      : (input.buyerFreeShipping ? 135 : 130),
    saleFeeAmount: input.listingTypeId === "gold_special" ? 14 : 20,
    percentageFee: input.listingTypeId === "gold_special" ? 12 : 16,
    fixedFeeAmount: 5,
    shippingCostAmount: input.buyerFreeShipping ? 15 : 7,
    buyerFreeShipping: input.buyerFreeShipping,
    mandatoryFreeShipping: false,
    billableWeightG: 500,
    shippingDiscountRate: input.buyerFreeShipping ? 50 : 0,
    shippingDiscountType: input.buyerFreeShipping ? "optional" : "none",
    shippingPromotedAmount: input.buyerFreeShipping ? 15 : null,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    quoteMetadata: JSON.stringify({ source: "official" }),
    quoteConfidence: "official",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 86,
    netProfit: 36,
    netMarginPercent: 30
  }));
  evaluateMlPriceScenario.mockReset();
  evaluateMlPriceScenario.mockImplementation(async (input: {
    price: number;
    listingTypeId: "gold_special" | "gold_pro";
    buyerFreeShipping: boolean;
  }) => ({
    listingTypeId: input.listingTypeId,
    suggestedPrice: input.price,
    saleFeeAmount: input.listingTypeId === "gold_special" ? 14 : 20,
    percentageFee: input.listingTypeId === "gold_special" ? 12 : 16,
    fixedFeeAmount: 5,
    shippingCostAmount: input.buyerFreeShipping ? 15 : 7,
    buyerFreeShipping: input.buyerFreeShipping,
    mandatoryFreeShipping: false,
    billableWeightG: 500,
    shippingDiscountRate: input.buyerFreeShipping ? 50 : 0,
    shippingDiscountType: input.buyerFreeShipping ? "optional" : "none",
    shippingPromotedAmount: input.buyerFreeShipping ? 15 : null,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    quoteMetadata: JSON.stringify({ source: "official" }),
    quoteConfidence: "official",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: input.price - 20 - 7,
    netProfit: input.price - 20 - 7 - 50,
    netMarginPercent: 15
  }));
  calculateMlPricingScenarioForReceivable.mockReset();
  calculateMlPricingScenarioForReceivable.mockImplementation(async (input: {
    listingTypeId: "gold_special" | "gold_pro";
    buyerFreeShipping: boolean;
    desiredNetReceivable: number;
  }) => ({
    listingTypeId: input.listingTypeId,
    // Preco resolvido cobre o valor desejado + taxa (20) + frete pago (7) -
    // mesmos numeros de taxa/frete ja usados no mock de evaluateMlPriceScenario
    // acima, so aplicados na direcao inversa (resolver preco, nao avaliar).
    suggestedPrice: input.desiredNetReceivable + 20 + 7,
    saleFeeAmount: input.listingTypeId === "gold_special" ? 14 : 20,
    percentageFee: input.listingTypeId === "gold_special" ? 12 : 16,
    fixedFeeAmount: 5,
    shippingCostAmount: input.buyerFreeShipping ? 15 : 7,
    buyerFreeShipping: input.buyerFreeShipping,
    mandatoryFreeShipping: false,
    billableWeightG: 500,
    shippingDiscountRate: input.buyerFreeShipping ? 50 : 0,
    shippingDiscountType: input.buyerFreeShipping ? "optional" : "none",
    shippingPromotedAmount: input.buyerFreeShipping ? 15 : null,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    quoteMetadata: JSON.stringify({ source: "official" }),
    quoteConfidence: "official",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: input.desiredNetReceivable,
    netProfit: input.desiredNetReceivable - 50,
    netMarginPercent: 15
  }));
  getActiveCompetitorSelections.mockReset();
  getActiveCompetitorSelections.mockResolvedValue([]);
});

describe("POST /api/projects/[id]/generate-ml-prices", () => {
  it("nao autenticado: 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const res = await POST(req(), { params: Promise.resolve({ id: "proj1" }) });
    expect(res.status).toBe(401);
  });

  it("rodada nova reaproveita a categoria que o operador ja confirmou na mao", async () => {
    pricingProductResultFindFirst.mockResolvedValue({
      categoryId: "MLB188064",
      categoryName: "Bermudas e Shorts",
      categoryPath: null,
      categorySuggestions: null,
      categoryConfirmedAt: new Date("2026-08-26T16:24:41.241Z")
    });
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ marginPercent: 20 }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(resolveMlPricingCategory).toHaveBeenCalledWith(
      expect.objectContaining({
        previouslyConfirmed: expect.objectContaining({ categoryId: "MLB188064" })
      })
    );
  });

  it("cria um PricingRun com projectId e userId preenchidos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({ marginPercent: 20 }), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();
    await waitForRunCompletion();

    expect(pricingRunCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ projectId: "proj1", userId: "u1", status: "processing" })
    }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        projectId: "proj1",
        id: { in: ["pr1"] },
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ],
        status: { not: "prohibited" }
      },
      select: {
        id: true,
        sku: true,
        gtin: true,
        originalName: true,
        price: true,
        rawSpreadsheetData: true,
        pricingListingTypeId: true,
        pricingBuyerFreeShipping: true,
        decisions: {
          where: { decision: "confirmed", candidateId: { not: null } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            candidate: {
              select: { mlItemId: true, mlProductId: true }
            }
          }
        }
      }
    }));
    expect(resolveMlPricingCategory).toHaveBeenCalledWith({
      productName: "Produto 1",
      gtin: null,
      confirmedCandidate: {
        mlItemId: "MLB-CONFIRMED",
        mlProductId: null
      },
      // Sem confirmacao manual anterior neste produto - quando existe, ela entra
      // aqui e ganha de tudo (ver resolveMlPricingCategory).
      previouslyConfirmed: null
    });
    expect(calculatePricingForRow).toHaveBeenCalledWith(expect.any(Object), null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true,
      resolvedCategory: {
        categoryId: "MLB123",
        categoryName: "Categoria oficial"
      }
    });
    expect(data).toMatchObject({ ok: true, total: 1, runId: "run1" });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed", okRows: 1, errorRows: 0, skippedRows: 0 }
    });
  });

  it("usa a reputacao selecionada na matriz, sem aceitar logistica configuravel, e audita a rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ reputation: "amarelo", logisticType: "fulfillment" }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({
      sellerReputation: "amarelo"
    }));
    expect(calculateMlPricingScenario).not.toHaveBeenCalledWith(expect.objectContaining({
      logistics: expect.anything()
    }));
    expect(pricingRunCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sellerReputation: "amarelo" })
    }));
  });

  it("aplica os encargos extras editados na rodada a todos os produtos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({
      marginPercent: 25,
      taxPercent: 7,
      extraPercent: 1.5,
      extraFixedFee: 2.75
    }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(calculatePricingForRow).toHaveBeenCalledWith(
      expect.objectContaining({
        "Margem desejada %": 25,
        "Imposto %": 7,
        "Taxa extra %": 1.5,
        "Taxa extra fixa": 2.75
      }),
      null,
      "pr1",
      expect.any(Object)
    );
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        desiredMarginPercent: 25,
        taxPercent: 7,
        extraPercent: 1.5,
        extraFixedFee: 2.75
      })
    );
  });

  it("persiste a matriz Classico e Premium com frete pago e gratis e todos os campos de auditoria", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ reputation: "amarelo", listingType: "Premium" }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
    expect(scenarios.map((item: any) => [item.listingTypeId, item.buyerShippingStatus])).toEqual([
      ["gold_special", "paid_by_buyer"],
      ["gold_special", "free"],
      ["gold_pro", "paid_by_buyer"],
      ["gold_pro", "free"]
    ]);
    expect(scenarios.every((item: any) => item.quoteSource === "official_api")).toBe(true);
    expect(calculateMlPricingScenario).toHaveBeenCalledTimes(4);
    expect(calculateMlPricingScenario.mock.calls.map(([input]: any[]) => [
      input.listingTypeId,
      input.buyerFreeShipping
    ])).toEqual([
      ["gold_special", false],
      ["gold_special", true],
      ["gold_pro", false],
      ["gold_pro", true]
    ]);
    expect(new Set(calculateMlPricingScenario.mock.calls.map(([input]: any[]) =>
      `${input.listingTypeId}:${input.buyerFreeShipping}`
    )).size).toBe(4);
    expect(scenarios[0]).toMatchObject({
      logisticType: "drop_off",
      shippingMode: "me2",
      sellerReputation: "amarelo",
      mandatoryFreeShipping: false,
      quotedAt: new Date("2026-07-26T12:00:00.000Z"),
      billableWeightG: 500,
      shippingDiscountRate: 0,
      shippingDiscountType: "none",
      shippingPromotedAmount: null,
      quoteMetadata: JSON.stringify({ source: "official" }),
      quoteConfidence: "official"
    });
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        listingTypeId: "gold_pro",
        buyerFreeShipping: false,
        suggestedPrice: 130
      })
    }));
  });

  it("remove apenas o cenario pago tornado obrigatoriamente gratis e usa o Premium gratis nos campos legados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    calculateMlPricingScenario.mockImplementation(async (input: any) => ({
      listingTypeId: input.listingTypeId,
      suggestedPrice: input.buyerFreeShipping ? (input.listingTypeId === "gold_special" ? 125 : 135) : null,
      saleFeeAmount: input.buyerFreeShipping ? 14 : null,
      percentageFee: input.buyerFreeShipping ? 12 : null,
      fixedFeeAmount: input.buyerFreeShipping ? 5 : null,
      shippingCostAmount: input.buyerFreeShipping ? 15 : null,
      buyerFreeShipping: input.buyerFreeShipping,
      mandatoryFreeShipping: true,
      billableWeightG: 500,
      shippingDiscountRate: 50,
      shippingDiscountType: "mandatory",
      shippingPromotedAmount: 15,
      quoteSource: "official_api",
      quotedAt: "2026-07-26T12:00:00.000Z",
      quoteMetadata: "{}",
      quoteConfidence: input.buyerFreeShipping ? "official" : "unavailable",
      missingContext: input.buyerFreeShipping ? null : "frete grátis obrigatório",
      taxAmount: input.buyerFreeShipping ? 0 : null,
      extraFeeAmount: input.buyerFreeShipping ? 0 : null,
      netReceivable: input.buyerFreeShipping ? 86 : null,
      netProfit: input.buyerFreeShipping ? 36 : null,
      netMarginPercent: input.buyerFreeShipping ? 30 : null
    }));
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
    expect(scenarios.map((item: any) => [item.listingTypeId, item.buyerShippingStatus])).toEqual([
      ["gold_special", "free"],
      ["gold_pro", "free"]
    ]);
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        listingTypeId: "gold_pro",
        buyerFreeShipping: true,
        suggestedPrice: 135
      })
    }));
  });

  it("usa Premium quando a escolha persistida no produto ja e gold_pro", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, pricingListingTypeId: "gold_pro" }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        listingTypeId: "gold_pro",
        buyerFreeShipping: false,
        suggestedPrice: 130
      })
    }));
  });

  it("usa Classico apenas quando o produto tem essa escolha explicita salva", async () => {
    // Premium (gold_pro) e o padrao do calculo de margem - Classico so
    // aparece se o produto tiver pricingListingTypeId="gold_special"
    // explicitamente salvo (regressao: sem isso, TODO produto sempre
    // calculava pela comissao/frete do Classico).
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, pricingListingTypeId: "gold_special" }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        listingTypeId: "gold_special",
        buyerFreeShipping: false,
        suggestedPrice: 120
      })
    }));
  });

  it("tipo de anuncio escolhido na rodada vence a escolha salva no produto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, pricingListingTypeId: "gold_pro" }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ listingTypeId: "gold_special" }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ listingTypeId: "gold_special", suggestedPrice: 120 })
    }));
  });

  it("reaproveita a cotacao de frete das ultimas 24h quando as dimensoes nao mudaram", async () => {
    const dimensions = { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 };
    const produtoComDimensoes = {
      ...produto,
      rawSpreadsheetData: JSON.stringify({
        Custo: 50,
        Altura: dimensions.heightCm,
        Largura: dimensions.widthCm,
        Comprimento: dimensions.lengthCm,
        PesoBruto: dimensions.weightG / 1000
      })
    };
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produtoComDimensoes]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});
    pricingListingScenarioFindMany.mockResolvedValue([{
      listingTypeId: "gold_pro",
      buyerShippingStatus: "paid_by_buyer",
      shippingCostAmount: 3.5,
      billableWeightG: 400,
      shippingDiscountRate: 0,
      shippingDiscountType: "none",
      shippingPromotedAmount: null,
      mandatoryFreeShipping: false,
      quoteMetadata: JSON.stringify({ request: { dimensions, price: 169 } })
    }]);

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingListingScenarioFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ pricingProductResult: { productReviewId: "pr1" } })
    }));
    const calls = calculateMlPricingScenario.mock.calls.map(([input]: any[]) => [
      input.listingTypeId,
      input.buyerFreeShipping,
      input.pinnedShipping?.shippingCostAmount ?? null
    ]);
    expect(calls).toEqual([
      ["gold_special", false, null],
      ["gold_special", true, null],
      ["gold_pro", false, 3.5],
      ["gold_pro", true, null]
    ]);
  });

  it("rota de projeto passa selecoes ativas como concorrentes curados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    getActiveCompetitorSelections.mockResolvedValue([{
      id: "selection-1",
      mlItemId: "MLB1",
      sellerId: "seller-1",
      title: "Concorrente escolhido",
      permalink: "https://produto.mercadolivre.com.br/MLB-1",
      imageUrl: "https://http2.mlstatic.com/image.jpg",
      lastCapturedPrice: 100,
      lastCapturedAt: new Date("2026-07-25T12:00:00.000Z")
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue({
      ...resultadoOk,
      competitors: [{ mlItemId: "MLB1", price: 100, isValidForPricing: true, competitorSelectionId: "selection-1" }]
    });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(calculatePricingForRow).toHaveBeenCalledWith(expect.any(Object), null, "pr1", expect.objectContaining({
      suppressAutomaticCompetitors: true,
      curatedCompetitors: [expect.objectContaining({ mlItemId: "MLB1", price: 100, competitorSelectionId: "selection-1" })]
    }));
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        competitors: { create: [expect.objectContaining({ competitorSelectionId: "selection-1", mlItemId: "MLB1", price: 100 })] }
      })
    }));
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ mlCompetitorAverage: 100 })
    }));
  });

  it("espelha e cria snapshots para todo o conjunto curado acima de 30 concorrentes", async () => {
    const selections = Array.from({ length: 31 }, (_, index) => ({
      id: `selection-${index + 1}`,
      mlItemId: `MLB${index + 1}`,
      sellerId: null,
      title: `Concorrente ${index + 1}`,
      permalink: `https://produto.mercadolivre.com.br/MLB-${index + 1}`,
      imageUrl: null,
      lastCapturedPrice: 100 + index,
      lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
      lastCaptureStatus: "updated"
    }));
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    getActiveCompetitorSelections.mockResolvedValue(selections);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue({
      ...resultadoOk,
      competitorAverage: 115,
      competitorCount: 31,
      competitors: selections.map((selection) => ({
        competitorSelectionId: selection.id,
        mlItemId: selection.mlItemId,
        price: selection.lastCapturedPrice,
        isValidForPricing: true
      }))
    });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    const engineOptions = calculatePricingForRow.mock.calls[0][3];
    const snapshots = pricingProductResultCreate.mock.calls[0][0].data.competitors.create;
    expect(engineOptions.curatedCompetitors).toHaveLength(31);
    expect(snapshots).toHaveLength(31);
    expect(snapshots.map((snapshot: { competitorSelectionId?: string }) => snapshot.competitorSelectionId))
      .toEqual(selections.map((selection) => selection.id));
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ mlCompetitorAverage: 115 })
    }));
  });

  it("grava PricingProductResult com productReviewId e competitors, e espelha os agregados no ProductReview", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingProductResultCreate.mock.calls[0][0].data).toMatchObject({
      pricingRunId: "run1",
      productReviewId: "pr1",
      categoryStatus: "confirmed_listing",
      categorySuggestions: "[]",
      categoryConfirmedAt: new Date("2026-07-28T12:00:00.000Z"),
      suggestedPrice: 130,
      competitors: { create: [expect.objectContaining({ mlItemId: "MLB1", price: 110 })] }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: { mlSuggestedPrice: 130, mlCompetitorAverage: null, mlShippingCost: 7, mlFeePercent: 16, mlPricedAt: expect.any(Date) }
    });
  });

  it("persiste categoria ausente sem permitir herdar fallback interno do engine", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    resolveMlPricingCategory.mockResolvedValue({
      categoryId: null,
      categoryName: null,
      categoryStatus: "missing",
      categorySuggestions: [],
      categoryConfirmedAt: null
    });
    calculatePricingForRow.mockResolvedValue({
      ...resultadoOk,
      categoryId: null,
      categoryName: null
    });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(calculatePricingForRow).toHaveBeenCalledWith(
      expect.any(Object),
      null,
      "pr1",
      expect.objectContaining({
        resolvedCategory: { categoryId: null, categoryName: null }
      })
    );
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          categoryId: null,
          categoryName: null,
          categoryStatus: "missing",
          categorySuggestions: "[]",
          categoryConfirmedAt: null
        })
      })
    );
  });

  it("nao salva o preco legado quando nao ha cotacao completa para garantir a margem", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue({ ...resultadoOk, categoryId: undefined });
    calculateMlPricingScenario.mockImplementation(async (input: any) => ({
      listingTypeId: input.listingTypeId,
      suggestedPrice: null,
      saleFeeAmount: null,
      percentageFee: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      buyerFreeShipping: input.buyerFreeShipping,
      mandatoryFreeShipping: false,
      billableWeightG: null,
      shippingDiscountRate: null,
      shippingDiscountType: null,
      shippingPromotedAmount: null,
      quoteSource: "official_api",
      quotedAt: "2026-07-26T12:00:00.000Z",
      quoteMetadata: JSON.stringify({ request: { categoryId: "" }, quote: null }),
      quoteConfidence: "unavailable",
      missingContext: "categoria do produto ausente",
      taxAmount: null,
      extraFeeAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    }));
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ marginPercent: 10 }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: null, status: "error" })
    }));
    const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
    expect(scenarios.map((scenario: any) => [scenario.listingTypeId, scenario.buyerShippingStatus])).toEqual([
      ["gold_special", "paid_by_buyer"],
      ["gold_special", "free"],
      ["gold_pro", "paid_by_buyer"],
      ["gold_pro", "free"]
    ]);
    expect(new Set(scenarios.map((scenario: any) =>
      `${scenario.listingTypeId}:${scenario.buyerShippingStatus}`
    )).size).toBe(4);
    expect(scenarios.every((scenario: any) =>
      scenario.quoteConfidence === "unavailable" &&
      scenario.suggestedPrice === null &&
      scenario.marketplaceFeeAmount === null &&
      scenario.shippingCostAmount === null &&
      scenario.netProfit === null &&
      scenario.netMarginPercent === null &&
      scenario.missingContext === "categoria do produto ausente"
    )).toBe(true);
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ mlSuggestedPrice: null, mlShippingCost: null, mlFeePercent: null })
    }));
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed_with_errors", okRows: 0, errorRows: 1, skippedRows: 0 }
    });
  });

  it("produto sem custo valido e pulado (skipped), sem chamar calculatePricingForRow", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, rawSpreadsheetData: JSON.stringify({}) }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();
    await waitForRunCompletion();

    expect(calculatePricingForRow).not.toHaveBeenCalled();
    expect(data).toMatchObject({ ok: true, total: 1, runId: "run1" });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed", okRows: 0, errorRows: 0, skippedRows: 1 }
    });
  });

  it("finaliza a rodada como completed_with_errors quando ha falha, e completed quando nao ha", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockRejectedValue(new Error("falha ML"));
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed_with_errors", okRows: 0, errorRows: 1, skippedRows: 0 }
    });
  });

  it("reverte resultado e snapshots quando o espelhamento no produto falha dentro da transacao", async () => {
    const committedResults: unknown[] = [];
    const stagedCreate = vi.fn(async (args) => ({ id: "res-staged", args }));
    const failingUpdate = vi.fn().mockRejectedValue(new Error("falha no espelhamento"));
    transaction.mockImplementation(async (callback) => {
      const stagedResults: unknown[] = [];
      const value = await callback({
        pricingProductResult: {
          create: async (args: unknown) => {
            stagedResults.push(args);
            return stagedCreate(args);
          }
        },
        productReview: { update: failingUpdate }
      });
      committedResults.push(...stagedResults);
      return value;
    });
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    const data = await response.json();
    await waitForRunCompletion();

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(stagedCreate).toHaveBeenCalledTimes(1);
    expect(failingUpdate).toHaveBeenCalledTimes(1);
    expect(committedResults).toEqual([]);
    expect(pricingProductResultCreate).not.toHaveBeenCalled();
    expect(productReviewUpdate).not.toHaveBeenCalled();
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed_with_errors", okRows: 0, errorRows: 1, skippedRows: 0 }
    });
    expect(data).toMatchObject({ ok: true, total: 1, runId: "run1" });
  });

  it("projeto nao encontrado ou sem acesso: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(null);
    const res = await POST(req(), { params: Promise.resolve({ id: "proj1" }) });
    expect(res.status).toBe(404);
    expect(pricingRunCreate).not.toHaveBeenCalled();
  });

  it("sem productReviewIds retorna 400 sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);

    const res = await POST(req({ productReviewIds: undefined }), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data).toMatchObject({ ok: false, error: "Selecione pelo menos um produto para gerar a precificação." });
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("filtra a busca de produtos pelos productReviewIds selecionados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ productReviewIds: ["pr1", "pr2"] }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["pr1", "pr2"] } })
    }));
  });

  it("modo manual: valor informado e recebivel desejado - preco resolvido cobre taxas por cima, nao usa o valor como preco final", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(
      req({ mode: "manual", manualPrices: { pr1: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    expect(res.status).toBe(200);
    await waitForRunCompletion();

    expect(calculateMlPricingScenarioForReceivable).toHaveBeenCalledWith(
      expect.objectContaining({ desiredNetReceivable: 79.9 })
    );
    expect(evaluateMlPriceScenario).not.toHaveBeenCalled();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 106.9, desiredMarginPercent: null })
    }));
  });

  it("modo manual sem preco informado grava erro claro, sem chamar o motor de precificacao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(
      req({ mode: "manual", manualPrices: {}, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    expect(res.status).toBe(200);
    await waitForRunCompletion();

    expect(calculatePricingForRow).not.toHaveBeenCalled();
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        productReviewId: "pr1",
        error: "Valor desejado não informado para este produto.",
        status: "error"
      })
    }));
  });

  it("modo manual: produto sem custo NAO e mais bloqueado, desde que tenha preco manual valido", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as never);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{
      id: "sem-custo-manual",
      sku: "SEM-CUSTO-MANUAL",
      gtin: null,
      originalName: "Produto sem custo, preco manual",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      req({ mode: "manual", manualPrices: { "sem-custo-manual": 79.9 } }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await waitForRunCompletion();

    expect(pricingProductResultCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling."
        })
      })
    );
  });

  it("modo margem: custo ausente continua bloqueando (regressao)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as never);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{
      id: "sem-custo-margem",
      sku: "SEM-CUSTO-MARGEM",
      gtin: null,
      originalName: "Produto sem custo, modo margem",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      req({ mode: "margin", marginPercent: 20 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await waitForRunCompletion();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "sem-custo-margem",
          error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
          status: "error"
        })
      })
    );
  });

  it("modo manual sem custo: cenarios persistidos nao tem lucro/margem inventados a partir de custo zero", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as never);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{
      id: "sem-custo-manual-2",
      sku: "SEM-CUSTO-MANUAL-2",
      gtin: null,
      originalName: "Produto sem custo, preco manual 2",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      req({ mode: "manual", manualPrices: { "sem-custo-manual-2": 79.9 } }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await waitForRunCompletion();

    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "sem-custo-manual-2"
    );
    const scenarios = call[0].data.scenarios?.create ?? [];
    expect(scenarios.length).toBeGreaterThan(0);
    for (const scenario of scenarios) {
      expect(scenario.netProfit).toBeNull();
      expect(scenario.netMarginPercent).toBeNull();
    }
  });
});

describe("calculatePricingForRow com categoria resolvida explicitamente", () => {
  it("nao herda categoria da descoberta quando a resolucao explicita e missing", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: true });
    meliFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: { results: [] }
    });
    meliFetchCached.mockImplementation(async (url: string) => ({
      ok: true,
      status: 200,
      body: url.includes("domain_discovery")
        ? [{
            category_id: "MLB999",
            category_name: "Fallback indevido",
            domain_id: null
          }]
        : { results: [] }
    }));
    calculateMlPricingScenario.mockResolvedValue({
      listingTypeId: "gold_special",
      suggestedPrice: null,
      saleFeeAmount: null,
      percentageFee: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      buyerFreeShipping: false,
      mandatoryFreeShipping: false,
      quoteConfidence: "unavailable",
      quoteSource: "official_api",
      quotedAt: "2026-07-28T12:00:00.000Z",
      billableWeightG: null,
      shippingDiscountRate: null,
      shippingDiscountType: null,
      shippingPromotedAmount: null,
      quoteMetadata: "{}",
      missingContext: "categoria ausente",
      taxAmount: null,
      extraFeeAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    });

    const actualPricingEngine = await vi.importActual<
      typeof import("@/lib/pricing-engine")
    >("@/lib/pricing-engine");
    const result = await actualPricingEngine.calculatePricingForRow({
      "Nome do Produto": "Produto sem categoria",
      Custo: 50
    }, null, undefined, {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true,
      resolvedCategory: {
        categoryId: null,
        categoryName: null
      }
    });

    expect(result.categoryId).toBeNull();
    expect(result.categoryName).toBeNull();
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "" })
    );
  });
});

it("explica na interface que comissao e envio usam a API oficial", () => {
  const source = readFileSync("components/MlPricingPanel.tsx", "utf8");
  expect(source).toContain(
    'setMessage("Gerando preços com comissão e custo de envio cotados na API oficial do Mercado Livre...");'
  );
});
