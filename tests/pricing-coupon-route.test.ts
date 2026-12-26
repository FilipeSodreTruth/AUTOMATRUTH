import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(),
  // Semantica real, como nos demais testes de rota: cliente e detectado pela role.
  isCliente: (u: { role?: string } | null) => u?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { pricingResultFindUnique } = vi.hoisted(() => ({
  pricingResultFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { pricingProductResult: { findUnique: pricingResultFindUnique } }
}));

const { calculateMlPricingScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario }));

import { POST } from "@/app/api/pricing/results/[id]/coupon/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1" };
const savedResult = {
  id: "result1",
  categoryId: "MLB123",
  categoryStatus: "confirmed_listing",
  cost: 50,
  suggestedPrice: 100,
  currentPrice: 90,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawInput: "{}",
  productReview: { rawSpreadsheetData: JSON.stringify({ Altura: 10, Largura: 20, Profundidade: 30, PesoBruto: 0.5 }) },
  pricingRun: { sellerReputation: "amarelo", userId: "u1", project }
};

function request(body: unknown = { desiredMarginPercent: 20 }) {
  return new Request("http://localhost/api/pricing/results/result1/coupon", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isAdmin).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  pricingResultFindUnique.mockReset();
  calculateMlPricingScenario.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isAdmin).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  pricingResultFindUnique.mockResolvedValue(savedResult);
  calculateMlPricingScenario.mockResolvedValue({
    suggestedPrice: 85,
    netMarginPercent: 20,
    quoteConfidence: "official"
  });
});

describe("POST /api/pricing/results/[id]/coupon", () => {
  it("resolve o preco final a partir da margem alvo", async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(data.scenario.suggestedPrice).toBe(85);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ desiredMarginPercent: 20, initialPrice: 100 })
    );
  });

  it("usa o custo atual mesmo quando a rodada é anterior à edição", async () => {
    pricingResultFindUnique.mockResolvedValue({ ...savedResult, productReview: { ...savedResult.productReview, cost: 65 } });
    await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({ cost: 65 }));
  });

  it("rejeita margem alvo invalida", async () => {
    const response = await POST(
      request({ desiredMarginPercent: "abc" }),
      { params: Promise.resolve({ id: "result1" }) }
    );
    expect(response.status).toBe(400);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("conta cliente recebe 403 sem tocar no banco", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, role: "cliente" } as never);
    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect(response.status).toBe(403);
    const data = await response.json();
    expect(data.error).toBe("Recurso indisponível para contas cliente.");
    expect(pricingResultFindUnique).not.toHaveBeenCalled();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });
});
