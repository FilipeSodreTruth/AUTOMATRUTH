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

import { calculatePricingForRow, resolveCatalogProducts } from "@/lib/pricing-engine";

beforeEach(() => {
  resolveCompetitorSource.mockReset();
  validateCatalogCandidates.mockReset();
  meliFetch.mockReset();
  meliFetchCached.mockReset();
  getMlConnectionStatus.mockReset();
});

function mockPricingFeeLookup() {
  getMlConnectionStatus.mockResolvedValue({ connected: true });
  meliFetch.mockResolvedValue({ ok: true, status: 200, body: { results: [] } });
  resolveCompetitorSource.mockResolvedValue(null);
  validateCatalogCandidates.mockResolvedValue([]);
  meliFetchCached.mockResolvedValue({
    ok: true,
    status: 200,
    body: [{
      listing_type_id: "gold_special",
      sale_fee_amount: 12,
      sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
    }]
  });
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

  it("marca frete gratis quando o operador escolhe absorver o frete abaixo do limite", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow({
      ...row,
      Custo: 20,
      "Preço Atual": 50,
      "Frete grátis": "always"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(result.suggestedPrice).toBeLessThan(79.9);
    expect(result.buyerFreeShipping).toBe(true);
  });

  it("mantem o Custo dos Envios na recomendacao quando o comprador paga o frete", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow({
      ...row,
      Custo: 20,
      "Preço Atual": 50,
      "Peso (g)": 300,
      "Frete grátis": "automatic"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(result.buyerFreeShipping).toBe(false);
    expect(result.shippingCostAmount).toBeGreaterThan(0);
  });
});
