import { describe, it, expect, vi, beforeEach } from "vitest";

const { resolveCompetitorSource } = vi.hoisted(() => ({ resolveCompetitorSource: vi.fn() }));
vi.mock("@/lib/pricing-competitor-source", () => ({ resolveCompetitorSource }));

const { validateCatalogCandidates } = vi.hoisted(() => ({ validateCatalogCandidates: vi.fn() }));
vi.mock("@/lib/pricing-catalog-validation", () => ({ validateCatalogCandidates }));

const { meliFetch, meliFetchCached, getMlConnectionStatus } = vi.hoisted(() => ({
  meliFetch: vi.fn(),
  meliFetchCached: vi.fn(),
  getMlConnectionStatus: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ meliFetch, meliFetchCached, getMlConnectionStatus }));

const { calculateMlPricingScenario, calculateMlPricingScenarioForReceivable } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  calculateMlPricingScenarioForReceivable: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable
}));

import { calculatePricingForRow, resolveCatalogProducts } from "@/lib/pricing-engine";

beforeEach(() => {
  resolveCompetitorSource.mockReset();
  validateCatalogCandidates.mockReset();
  meliFetch.mockReset();
  meliFetchCached.mockReset();
  getMlConnectionStatus.mockReset();
  calculateMlPricingScenario.mockReset();
  calculateMlPricingScenarioForReceivable.mockReset();
});

function mockPricingFeeLookup() {
  getMlConnectionStatus.mockResolvedValue({ connected: true });
  meliFetch.mockResolvedValue({ ok: true, status: 200, body: { results: [] } });
  resolveCompetitorSource.mockResolvedValue(null);
  validateCatalogCandidates.mockResolvedValue([]);
  meliFetchCached.mockResolvedValue({
    ok: true,
    status: 200,
    body: []
  });
  calculateMlPricingScenario.mockResolvedValue(officialScenario());
}

function officialScenario(overrides: Record<string, unknown> = {}) {
  return {
    listingTypeId: "gold_special",
    suggestedPrice: 100,
    saleFeeAmount: 12,
    percentageFee: 12,
    fixedFeeAmount: 0,
    shippingCostAmount: 7.6,
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    quoteConfidence: "official",
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    billableWeightG: 761,
    shippingDiscountRate: 0.2,
    shippingDiscountType: "none",
    shippingPromotedAmount: 9.5,
    quoteMetadata: "{}",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 80.4,
    netProfit: 30.4,
    netMarginPercent: 30.4,
    ...overrides
  };
}

describe("resolveCatalogProducts", () => {
  it("sem productReviewId: retorna os candidatos ranqueados sem mudanca (fluxo avulso intacto)", async () => {
    const ranked = [{ id: "A", name: "A" }];
    const result = await resolveCatalogProducts({ productName: "X", rankedCandidates: ranked });
    expect(result).toBe(ranked);
    expect(resolveCompetitorSource).not.toHaveBeenCalled();
  });

  it("vinculo confirmado com catalogProductId: usa direto, pula validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "MLB1", title: "Produto confirmado", skipAiValidation: true });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [{ id: "OUTRO", name: "Outro" }] });
    expect(result).toEqual([{ id: "MLB1", name: "Produto confirmado", __pricingMatchStrict: true }]);
    expect(validateCatalogCandidates).not.toHaveBeenCalled();
  });

  it("vinculo confirmado so com mlItemId: resolve o catalog_product_id via GET /items/{id}", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", title: "Fallback", skipAiValidation: true });
    meliFetch.mockResolvedValue({ ok: true, status: 200, body: { catalog_product_id: "MLB2", title: "Titulo do item" } });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [] });
    expect(meliFetch).toHaveBeenCalledWith("/items/MLB999");
    expect(result).toEqual([{ id: "MLB2", name: "Titulo do item", __pricingMatchStrict: true }]);
  });

  it("vinculo confirmado quebrado (item nao existe mais no ML): retorna vazio, nao cai pra busca normal", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", skipAiValidation: true });
    meliFetch.mockResolvedValue({ ok: false, status: 404, body: {} });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [{ id: "A", name: "A" }] });
    expect(result).toEqual([]);
    expect(validateCatalogCandidates).not.toHaveBeenCalled();
  });

  it("vinculo fraco: semeia o candidato e passa TODOS (semente + ranqueados) pela validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "MLB3", title: "Semente fraca", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([{ id: "MLB3", name: "Semente fraca" }]);
    const ranked = [{ id: "A", name: "A" }];
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", brand: "Marca", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", "Marca", [{ id: "MLB3", name: "Semente fraca" }, { id: "A", name: "A" }]);
    expect(result).toEqual([{ id: "MLB3", name: "Semente fraca" }]);
  });

  it("sem vinculo algum: passa so os candidatos ranqueados pela validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue(null);
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "A" }, { id: "B", name: "B" }];
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, ranked);
    expect(result).toEqual([]);
  });

  it("dedupe: candidato semente com mesmo id de um ja ranqueado nao duplica (semente ganha)", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "A", title: "Semente", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "Ranqueado" }];
    await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, [{ id: "A", name: "Semente" }]);
  });

  it("vinculo fraco sem catalogProductId (so mlItemId, ex: manual_source): nao semeia, so valida os ranqueados", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "A" }];
    await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, ranked);
    expect(meliFetch).not.toHaveBeenCalled();
  });
});

describe("calculatePricingForRow com concorrentes curados", () => {
  const row = {
    "Nome do Produto": "Produto de teste",
    Custo: 50,
    "Preço Atual": 100,
    "Categoria ML": "MLB123"
  };

  it("concorrentes curados substituem busca de catalogo e preservam os ML ids", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(row, null, "pr1", {
      curatedCompetitors: [{ mlItemId: "MLB1", title: "Escolhido", price: 100, isValidForPricing: true }],
      suppressAutomaticCompetitors: true
    });

    expect(result.competitors).toEqual([expect.objectContaining({ mlItemId: "MLB1", price: 100 })]);
    expect(resolveCompetitorSource).not.toHaveBeenCalled();
    expect(meliFetch).not.toHaveBeenCalledWith(expect.stringContaining("/items"), expect.anything());
  });

  it("produto de projeto sem conjunto suprime fallback e retorna zero concorrentes", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(row, null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true
    });

    expect(result.competitorCount).toBe(0);
    expect(result.competitivenessStatus).toBe("Sem concorrentes atualizados");
  });

  it("preserva todos os concorrentes curados, sem aplicar o limite automatico de 30", async () => {
    mockPricingFeeLookup();
    const curatedCompetitors = Array.from({ length: 31 }, (_, index) => ({
      mlItemId: `MLB${index + 1}`,
      price: 100 + index,
      isValidForPricing: true
    }));

    const result = await calculatePricingForRow(row, null, "pr1", {
      curatedCompetitors,
      suppressAutomaticCompetitors: true
    });

    expect(result.competitors).toHaveLength(31);
    expect(result.competitorCount).toBe(31);
    expect(result.competitorAverage).toBe(115);
    expect(result.competitors.at(-1)).toEqual(expect.objectContaining({ mlItemId: "MLB31", price: 130 }));
  });

  it("sem opcoes preserva a busca automatica de concorrentes para planilha avulsa", async () => {
    mockPricingFeeLookup();
    meliFetch.mockReset();
    meliFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { results: [{ id: "CAT1", name: "Produto de teste" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { results: [{ id: "MLB900", title: "Produto de teste", price: 99 }] } });

    const result = await calculatePricingForRow(row, null);

    expect(result.competitors).toEqual([expect.objectContaining({ mlItemId: "MLB900", price: 99 })]);
    expect(meliFetch).toHaveBeenCalledWith(
      "https://api.mercadolibre.com/products/CAT1/items",
      expect.any(Object)
    );
  });

  it("marca frete gratis quando o operador escolhe absorver o frete", async () => {
    mockPricingFeeLookup();
    calculateMlPricingScenario.mockResolvedValue(officialScenario({
      buyerFreeShipping: true,
      shippingCostAmount: 6.4
    }));

    const result = await calculatePricingForRow({
      ...row,
      Custo: 20,
      "Preço Atual": 50,
      "Frete grátis": "always"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({
      buyerFreeShipping: true
    }));
    expect(result.buyerFreeShipping).toBe(true);
  });

  it("usa o motor oficial depois de resolver categoria e embalagem", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow({
      "Nome do Produto": "Produto",
      Custo: 50,
      "Categoria ML": "MLB123",
      "Reputação vendedor": "Amarela",
      "Altura do Produto Embalado(cm)": 10,
      "Largura do Produto Embalado(cm)": 20,
      "Profundidade do produto Embalado(cm)": 30,
      PesoBruto: 0.761
    }, null, undefined, { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({
      categoryId: "MLB123",
      sellerReputation: "amarelo",
      dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 761 }
    }));
    expect(result.suggestedPrice).toBe(100);
    expect(result.marketplaceFeeAmount).toBe(12);
    expect(result.buyerFreeShipping).toBe(false);
    expect(result.shippingCostAmount).toBe(7.6);
    expect(result.scenarios).toEqual([officialScenario()]);
  });

  it("mantem cotacao indisponivel explicita sem inventar margem ou frete", async () => {
    mockPricingFeeLookup();
    calculateMlPricingScenario.mockResolvedValue(officialScenario({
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
    }));

    const result = await calculatePricingForRow(row, null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true
    });

    expect(result).toMatchObject({
      suggestedPrice: null,
      marketplaceFeePercent: null,
      marketplaceFeeAmount: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      status: "error",
      error: "dimensões do produto ausentes"
    });
    expect(result.scenarios[0]).toMatchObject({
      quoteConfidence: "unavailable",
      netProfit: null,
      netMarginPercent: null
    });
  });
});

describe("calculatePricingForRow com allowMissingCost (preco manual sem custo)", () => {
  const rowSemCusto = {
    "Nome do Produto": "Produto sem custo",
    Custo: "",
    "Preço Atual": 100,
    "Categoria ML": "MLB123"
  };

  it("sem allowMissingCost: custo ausente continua retornando erro (regressao)", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(rowSemCusto, null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true
    });

    expect(result.status).toBe("error");
    expect(result.error).toContain("sem custo valido");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("com allowMissingCost: custo ausente NAO bloqueia - resolve categoria/concorrentes normalmente", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(rowSemCusto, null, "pr1", {
      curatedCompetitors: [{ mlItemId: "MLB1", title: "Concorrente", price: 90, isValidForPricing: true }],
      suppressAutomaticCompetitors: true,
      allowMissingCost: true
    });

    expect(result.cost).toBeNull();
    expect(result.competitors).toEqual([expect.objectContaining({ mlItemId: "MLB1", price: 90 })]);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({ cost: 0 }));
  });
});

describe("calculatePricingForRow com Valor Liquido Desejado (planilha avulsa)", () => {
  it("linha com Valor Liquido Desejado chama calculateMlPricingScenarioForReceivable, nao calculateMlPricingScenario, e nao exige custo", async () => {
    mockPricingFeeLookup();
    calculateMlPricingScenarioForReceivable.mockResolvedValue(
      officialScenario({ suggestedPrice: 120, netReceivable: 100 })
    );

    const result = await calculatePricingForRow({
      "Nome do Produto": "Produto valor desejado",
      Custo: "",
      "Preço Atual": 90,
      "Categoria ML": "MLB123",
      "Valor Liquido Desejado": "100,00"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenarioForReceivable).toHaveBeenCalledWith(
      expect.objectContaining({ desiredNetReceivable: 100 })
    );
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(result.status).not.toBe("error");
    expect(result.cost).toBeNull();
  });

  it("linha sem Valor Liquido Desejado continua no modo margem, exigindo custo (regressao)", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow({
      "Nome do Produto": "Produto sem valor desejado",
      Custo: "",
      "Preço Atual": 90,
      "Categoria ML": "MLB123"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenarioForReceivable).not.toHaveBeenCalled();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(result.status).toBe("error");
    expect(result.error).toContain("sem custo valido");
  });
});
