import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { pricingResultFindUnique } = vi.hoisted(() => ({
  pricingResultFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingProductResult: { findUnique: pricingResultFindUnique }
  }
}));

const { evaluateMlPriceScenarios } = vi.hoisted(() => ({
  evaluateMlPriceScenarios: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ evaluateMlPriceScenarios }));

import { POST } from "@/app/api/pricing/results/[id]/simulate/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1" };
const savedResult = {
  id: "result1",
  categoryId: "MLB123",
  categoryStatus: "confirmed_listing",
  cost: 50,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawInput: "{}",
  productReview: {
    rawSpreadsheetData: JSON.stringify({
      Altura: 10,
      Largura: 20,
      Profundidade: 30,
      PesoBruto: 0.5
    })
  },
  pricingRun: {
    sellerReputation: "amarelo",
    userId: "u1",
    project
  }
};

function request(body: unknown = { price: 35.9, buyerFreeShipping: true }) {
  return new Request("http://localhost/api/pricing/results/result1/simulate", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isAdmin).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  pricingResultFindUnique.mockReset();
  evaluateMlPriceScenarios.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isAdmin).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  pricingResultFindUnique.mockResolvedValue(savedResult);
  evaluateMlPriceScenarios.mockResolvedValue([]);
});

describe("POST /api/pricing/results/[id]/simulate", () => {
  it("simula com o custo atual do cadastro em vez do custo da rodada", async () => {
    pricingResultFindUnique.mockResolvedValue({ ...savedResult,
      productReview: { ...savedResult.productReview, cost: 28.25 } });
    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenarios).toHaveBeenCalledWith(expect.objectContaining({ cost: 28.25 }));
  });

  it("custo removido no cadastro nao ressuscita o custo da rodada", async () => {
    pricingResultFindUnique.mockResolvedValue({ ...savedResult,
      productReview: { ...savedResult.productReview, cost: null } });
    evaluateMlPriceScenarios.mockResolvedValue([{ netProfit: 40, netMarginPercent: 50 }]);
    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect((await response.json()).scenarios[0]).toMatchObject({ netProfit: null, netMarginPercent: null });
  });

  it("simula preco de produto sem custo - cotacao sai, lucro e margem ficam nulos", async () => {
    pricingResultFindUnique.mockResolvedValue({ ...savedResult, cost: null });
    evaluateMlPriceScenarios.mockResolvedValue([
      { listingTypeId: "gold_special", quoteConfidence: "official", netReceivable: 30, netProfit: 30, netMarginPercent: 83 }
    ]);

    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenarios).toHaveBeenCalledWith(expect.objectContaining({ cost: 0 }));
    expect(data.scenarios[0]).toMatchObject({ netReceivable: 30, netProfit: null, netMarginPercent: null });
  });

  it("so permite estimativa com categoria sugerida mediante opt-in explicito", async () => {
    pricingResultFindUnique.mockResolvedValue({
      ...savedResult,
      categoryStatus: "suggested"
    });
    evaluateMlPriceScenarios.mockResolvedValue([
      { listingTypeId: "gold_special", quoteConfidence: "official" }
    ]);

    const blocked = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });
    expect(blocked.status).toBe(422);
    expect(evaluateMlPriceScenarios).not.toHaveBeenCalled();

    const estimate = await POST(request({
      price: 35.9,
      buyerFreeShipping: true,
      allowUnconfirmedCategory: true
    }), {
      params: Promise.resolve({ id: "result1" })
    });
    expect(estimate.status).toBe(200);
    expect(await estimate.json()).toEqual({
      ok: true,
      approvalEligible: false,
      scenarios: [
        { listingTypeId: "gold_special", quoteConfidence: "official" }
      ]
    });
  });

  it.each([false, "true", 1])(
    "nao trata %j como opt-in para categoria sugerida",
    async (allowUnconfirmedCategory) => {
      pricingResultFindUnique.mockResolvedValue({
        ...savedResult,
        categoryStatus: "suggested"
      });

      const response = await POST(request({
        price: 35.9,
        allowUnconfirmedCategory
      }), {
        params: Promise.resolve({ id: "result1" })
      });

      expect(response.status).toBe(422);
      expect(evaluateMlPriceScenarios).not.toHaveBeenCalled();
    }
  );

  it.each([null, ""])(
    "mantem 422 para categoryId ausente mesmo com opt-in: %j",
    async (categoryId) => {
      pricingResultFindUnique.mockResolvedValue({
        ...savedResult,
        categoryId,
        categoryStatus: "missing"
      });

      const response = await POST(request({
        price: 35.9,
        allowUnconfirmedCategory: true
      }), {
        params: Promise.resolve({ id: "result1" })
      });

      expect(response.status).toBe(422);
      expect(evaluateMlPriceScenarios).not.toHaveBeenCalled();
    }
  );

  it("retorna 401 sem consultar o resultado quando nao ha sessao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(401);
    expect(pricingResultFindUnique).not.toHaveBeenCalled();
  });

  it("retorna 404 quando o resultado nao existe ou o projeto nao e acessivel", async () => {
    pricingResultFindUnique.mockResolvedValue(savedResult);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(404);
    expect(evaluateMlPriceScenarios).not.toHaveBeenCalled();
  });

  it("permite ao dono simular uma rodada avulsa e executa a cotacao", async () => {
    pricingResultFindUnique.mockResolvedValue({
      ...savedResult,
      pricingRun: {
        ...savedResult.pricingRun,
        project: null
      }
    });

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenarios).toHaveBeenCalledOnce();
  });

  it("permite ao admin simular uma rodada avulsa de outro usuario", async () => {
    pricingResultFindUnique.mockResolvedValue({
      ...savedResult,
      pricingRun: {
        ...savedResult.pricingRun,
        userId: "outro-usuario",
        project: null
      }
    });
    vi.mocked(isAdmin).mockReturnValue(true);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenarios).toHaveBeenCalledOnce();
  });

  it("oculta rodada avulsa de operador sem vinculo", async () => {
    pricingResultFindUnique.mockResolvedValue({
      ...savedResult,
      pricingRun: {
        ...savedResult.pricingRun,
        userId: "outro-usuario",
        project: null
      }
    });

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(404);
    expect(evaluateMlPriceScenarios).not.toHaveBeenCalled();
  });

  it.each([
    { price: 0 },
    { price: -1 },
    { price: "nao-e-numero" },
    {}
  ])("retorna 400 para preco invalido: %j", async (body) => {
    const response = await POST(request(body), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(response.status).toBe(400);
    expect(pricingResultFindUnique).not.toHaveBeenCalled();
  });

  it("recota com a reputacao da rodada e ignora perfil da credencial", async () => {
    await POST(request({ price: 35.9, buyerFreeShipping: true }), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(evaluateMlPriceScenarios).toHaveBeenCalledWith({
      categoryId: "MLB123",
      price: 35.9,
      cost: 50,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      buyerFreeShipping: true,
      dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 },
      sellerReputation: "amarelo"
    });
  });

  it("nao transforma preco alto em frete gratis antes da resposta oficial", async () => {
    await POST(request({ price: 150, buyerFreeShipping: false }), {
      params: Promise.resolve({ id: "result1" })
    });

    expect(evaluateMlPriceScenarios).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 150,
        buyerFreeShipping: false
      })
    );
  });

  it("repassa dimensoes ausentes para o motor produzir indisponibilidade explicita", async () => {
    pricingResultFindUnique.mockResolvedValue({
      ...savedResult,
      productReview: {
        rawSpreadsheetData: JSON.stringify({ Altura: 10, Largura: 20 })
      }
    });
    evaluateMlPriceScenarios.mockResolvedValue([
      {
        listingTypeId: "gold_special",
        quoteConfidence: "unavailable",
        missingContext: "dimensões do produto ausentes"
      },
      {
        listingTypeId: "gold_pro",
        quoteConfidence: "unavailable",
        missingContext: "dimensões do produto ausentes"
      }
    ]);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "result1" })
    });
    const data = await response.json();

    expect(evaluateMlPriceScenarios).toHaveBeenCalledWith(
      expect.objectContaining({ dimensions: null })
    );
    expect(data.scenarios).toHaveLength(2);
    expect(data.scenarios.every((scenario: any) =>
      scenario.quoteConfidence === "unavailable" &&
      scenario.missingContext === "dimensões do produto ausentes"
    )).toBe(true);
  });

  it("preserva frete obrigatorio e metadados oficiais na resposta", async () => {
    evaluateMlPriceScenarios.mockResolvedValue([
      {
        listingTypeId: "gold_special",
        buyerFreeShipping: false,
        mandatoryFreeShipping: true,
        quoteConfidence: "unavailable",
        quoteSource: "official_api",
        billableWeightG: 500,
        shippingDiscountType: "mandatory",
        missingContext: "frete grátis obrigatório para o preço e contexto informados"
      },
      {
        listingTypeId: "gold_pro",
        buyerFreeShipping: false,
        mandatoryFreeShipping: true,
        quoteConfidence: "unavailable",
        quoteSource: "official_api_cache",
        billableWeightG: 500,
        shippingDiscountType: "mandatory",
        missingContext: "frete grátis obrigatório para o preço e contexto informados"
      }
    ]);

    const response = await POST(request({ price: 150, buyerFreeShipping: false }), {
      params: Promise.resolve({ id: "result1" })
    });
    const data = await response.json();

    expect(data).toMatchObject({
      ok: true,
      approvalEligible: true,
      scenarios: [
        {
          mandatoryFreeShipping: true,
          quoteSource: "official_api",
          billableWeightG: 500,
          shippingDiscountType: "mandatory",
          quoteConfidence: "unavailable"
        },
        {
          mandatoryFreeShipping: true,
          quoteSource: "official_api_cache",
          quoteConfidence: "unavailable"
        }
      ]
    });
  });
});
