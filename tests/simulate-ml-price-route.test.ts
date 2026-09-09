import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique } }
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

const { getMlConnectionStatus } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ getMlConnectionStatus }));

import { POST } from "@/app/api/projects/[id]/simulate-ml-price/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };

const validBody = {
  cost: "50,00",
  weightG: "500",
  heightCm: "10",
  widthCm: "12",
  lengthCm: "20",
  categoryId: "MLB123",
  categoryName: "Categoria teste",
  listingTypeId: "gold_special",
  buyerFreeShipping: false,
  sellerReputation: "verde",
  marginPercent: "20",
  taxPercent: "0",
  extraPercent: "0",
  extraFixedFee: "0"
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/projects/project-1/simulate-ml-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  calculateMlPricingScenario.mockReset();
  evaluateMlPriceScenario.mockReset();
  evaluateMlPriceScenario.mockResolvedValue({ suggestedPrice: 90, netMarginPercent: 5 });
  getMlConnectionStatus.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  getMlConnectionStatus.mockResolvedValue({ connected: true });
  calculateMlPricingScenario.mockResolvedValue({
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 14,
    percentageFee: 12,
    fixedFeeAmount: 5,
    shippingCostAmount: 7,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: null,
    quoteSource: "official_api",
    quotedAt: "2026-08-06T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: "{}",
    suggestedPrice: 120,
    quoteConfidence: "official",
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 99,
    netProfit: 49,
    netMarginPercent: 20
  });
});

describe("POST /api/projects/[id]/simulate-ml-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(403);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 404 quando o projeto não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(404);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it.each([
    ["cost", "0"],
    ["weightG", "0"],
    ["heightCm", "0"],
    ["widthCm", "0"],
    ["lengthCm", "abc"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 400 quando categoryId está vazio", async () => {
    const response = await POST(
      request({ ...validBody, categoryId: "" }),
      context
    );

    expect(response.status).toBe(400);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 400 quando taxPercent contém texto sem dígito", async () => {
    const response = await POST(
      request({ ...validBody, taxPercent: "abc" }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 400 quando marginPercent está em branco", async () => {
    const response = await POST(
      request({ ...validBody, marginPercent: "" }),
      context
    );

    expect(response.status).toBe(400);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("aceita marginPercent igual a 0 (cenário de break-even)", async () => {
    const response = await POST(
      request({ ...validBody, marginPercent: "0" }),
      context
    );

    expect(response.status).toBe(200);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ desiredMarginPercent: 0 })
    );
  });

  it("trata taxPercent/extraPercent/extraFixedFee ausentes ou em branco como 0", async () => {
    const { taxPercent: _taxPercent, ...rest } = validBody;
    const response = await POST(
      request({ ...rest, extraPercent: "", extraFixedFee: "" }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ taxPercent: 0, extraPercent: 0, extraFixedFee: 0 })
    );
  });

  it("retorna 400 quando o Mercado Livre não está conectado, sem chamar o motor de cálculo", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: false });

    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("Mercado Livre não conectado");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("chama calculateMlPricingScenario com os campos convertidos e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(calculateMlPricingScenario).toHaveBeenCalledWith({
      categoryId: "MLB123",
      listingTypeId: "gold_special",
      cost: 50,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      buyerFreeShipping: false,
      dimensions: { heightCm: 10, widthCm: 12, lengthCm: 20, weightG: 500 },
      sellerReputation: "verde",
      initialPrice: 100,
      desiredMarginPercent: 20
    });
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.scenario.suggestedPrice).toBe(120);
  });

  it("com preço fixo, cota aquele preço em vez de convergir pela margem", async () => {
    const response = await POST(
      request({ ...validBody, marginPercent: "", price: "90,00" }),
      context
    );
    const body = await response.json();

    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(
      expect.objectContaining({ price: 90, cost: 50, listingTypeId: "gold_special" })
    );
    expect(response.status).toBe(200);
    expect(body.scenario.netMarginPercent).toBe(5);
  });

  it("arredonda dimensões e peso antes de cotar (API do ML exige inteiros no formato AlturaxLarguraxComprimento,Peso)", async () => {
    await POST(
      request({
        ...validBody,
        weightG: "0,25",
        heightCm: "22,1",
        widthCm: "16,4",
        lengthCm: "7,9"
      }),
      context
    );

    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        dimensions: { heightCm: 23, widthCm: 17, lengthCm: 8, weightG: 1 }
      })
    );
  });
});
