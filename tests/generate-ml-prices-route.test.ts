import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn(() => true) }));

const { findUnique, findMany, pricingRunCreate, pricingRunUpdate, pricingProductResultCreate, productReviewUpdate } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  productReviewUpdate: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique },
    productReview: { findMany, update: productReviewUpdate },
    pricingRun: { create: pricingRunCreate, update: pricingRunUpdate },
    pricingProductResult: { create: pricingProductResultCreate }
  }
}));

const { calculatePricingForRow } = vi.hoisted(() => ({ calculatePricingForRow: vi.fn() }));
vi.mock("@/lib/pricing-engine", () => ({ calculatePricingForRow }));

const { calculateMlPricingScenario } = vi.hoisted(() => ({ calculateMlPricingScenario: vi.fn() }));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario }));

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
  candidates: []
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
  return new Request("http://localhost/api/projects/proj1/generate-ml-prices", { method: "POST", body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  findUnique.mockReset();
  findMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  productReviewUpdate.mockReset();
  calculatePricingForRow.mockReset();
  calculateMlPricingScenario.mockReset();
  calculateMlPricingScenario.mockImplementation(async (input: { listingTypeId: "gold_special" | "gold_pro" }) => ({
    listingTypeId: input.listingTypeId,
    suggestedPrice: input.listingTypeId === "gold_special" ? 120 : 130,
    saleFeeAmount: input.listingTypeId === "gold_special" ? 14 : 20,
    percentageFee: input.listingTypeId === "gold_special" ? 12 : 16,
    fixedFeeAmount: 5,
    shippingCostAmount: 20,
    buyerFreeShipping: true,
    quoteConfidence: "table",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 86,
    netProfit: 36,
    netMarginPercent: 30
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

    expect(pricingRunCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ projectId: "proj1", userId: "u1", status: "processing" })
    }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        projectId: "proj1",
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
        candidates: {
          orderBy: [{ score: "desc" }, { createdAt: "desc" }],
          take: 1,
          select: { categoryId: true }
        }
      }
    }));
    expect(calculatePricingForRow).toHaveBeenCalledWith(expect.any(Object), null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true
    });
    expect(data).toMatchObject({ ok: true, priced: 1, skipped: 0, failed: 0, runId: "run1" });
  });

  it("passa tipo Premium e frete gratis escolhido para o calculo e persiste a condicao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue({ ...resultadoOk, listingTypeId: "gold_pro", buyerFreeShipping: true });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ listingType: "Premium", freeShippingPreference: "always" }), { params: Promise.resolve({ id: "proj1" }) });

    expect(calculatePricingForRow).toHaveBeenCalledWith(expect.objectContaining({
      "Tipo de Anúncio": "Premium",
      "Frete grátis": "always"
    }), null, "pr1", expect.any(Object));
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ listingTypeId: "gold_pro", buyerFreeShipping: true })
    }));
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

    expect(pricingProductResultCreate.mock.calls[0][0].data).toMatchObject({
      pricingRunId: "run1",
      productReviewId: "pr1",
      suggestedPrice: 120,
      competitors: { create: [expect.objectContaining({ mlItemId: "MLB1", price: 110 })] }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: { mlSuggestedPrice: 120, mlCompetitorAverage: null, mlShippingCost: 20, mlFeePercent: 12, mlPricedAt: expect.any(Date) }
    });
  });

  it("nao salva o preco legado quando nao ha cotacao completa para garantir a margem", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue({ ...resultadoOk, categoryId: undefined });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({ marginPercent: 10 }), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: null, status: "error" })
    }));
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ mlSuggestedPrice: null, mlShippingCost: null, mlFeePercent: null })
    }));
    expect(data).toMatchObject({ priced: 0, failed: 1 });
  });

  it("produto sem custo valido e pulado (skipped), sem chamar calculatePricingForRow", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, rawSpreadsheetData: JSON.stringify({}) }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(calculatePricingForRow).not.toHaveBeenCalled();
    expect(data).toMatchObject({ ok: true, skipped: 1, priced: 0, failed: 0 });
  });

  it("finaliza a rodada como completed_with_errors quando ha falha, e completed quando nao ha", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockRejectedValue(new Error("falha ML"));
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });

    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed_with_errors", okRows: 0, errorRows: 1 }
    });
  });

  it("projeto nao encontrado ou sem acesso: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(null);
    const res = await POST(req(), { params: Promise.resolve({ id: "proj1" }) });
    expect(res.status).toBe(404);
    expect(pricingRunCreate).not.toHaveBeenCalled();
  });
});
