import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/ml-market", () => ({
  fetchCompetitorPricing: vi.fn(),
  fetchListingFee: vi.fn()
}));

const { productFindUnique, pricingResultFindFirst } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  pricingResultFindFirst: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    pricingProductResult: { findFirst: pricingResultFindFirst }
  }
}));

import { GET } from "@/app/api/products/[id]/market/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { fetchCompetitorPricing, fetchListingFee } from "@/lib/ml-market";
import { getSessionUser } from "@/lib/session";

const user = { id: "u1", role: "operador" };
const product = {
  id: "pr1",
  project: { id: "project1", ownerId: "u1" },
  price: 150,
  candidates: [{
    id: "candidate1",
    mlProductId: "MLB-CATALOG",
    categoryId: "MLB123",
    price: 145,
    title: "Produto oficial",
    name: null,
    categoryName: "Categoria"
  }],
  decisions: []
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  vi.mocked(fetchCompetitorPricing).mockReset();
  vi.mocked(fetchListingFee).mockReset();
  productFindUnique.mockReset();
  pricingResultFindFirst.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue(product);
  vi.mocked(fetchCompetitorPricing).mockResolvedValue(null);
  vi.mocked(fetchListingFee).mockResolvedValue(null);
});

async function getMarket() {
  const response = await GET(
    new Request("http://localhost/api/products/pr1/market"),
    { params: Promise.resolve({ id: "pr1" }) }
  );
  return response.json();
}

describe("GET /api/products/[id]/market", () => {
  it("devolve todos os campos do ultimo snapshot oficial persistido", async () => {
    pricingResultFindFirst.mockResolvedValue({
      pricingRun: { sellerReputation: "amarelo" },
      scenarios: [{
        sellerReputation: "amarelo",
        shippingCostAmount: 21.5,
        billableWeightG: 1250,
        buyerShippingStatus: "free",
        mandatoryFreeShipping: true,
        quoteSource: "official_api_cache",
        quotedAt: new Date("2026-07-27T12:00:00.000Z")
      }]
    });

    const body = await getMarket();

    expect(pricingResultFindFirst).toHaveBeenCalledWith({
      where: { productReviewId: "pr1" },
      orderBy: { createdAt: "desc" },
      include: {
        pricingRun: { select: { sellerReputation: true } },
        scenarios: { orderBy: { createdAt: "desc" }, take: 1 }
      }
    });
    expect(body.shipping).toEqual({
      reputation: "amarelo",
      cost: 21.5,
      billableWeightG: 1250,
      buyerShippingStatus: "free",
      mandatory: true,
      quoteSource: "official_api_cache",
      quotedAt: "2026-07-27T12:00:00.000Z"
    });
    expect(body.shippingMessage).toBeNull();
  });

  it("instrui a gerar precificacao quando nao existe snapshot", async () => {
    pricingResultFindFirst.mockResolvedValue(null);

    const body = await getMarket();

    expect(body.shipping).toBeNull();
    expect(body.shippingMessage).toContain("Gere a precificacao");
  });
});
