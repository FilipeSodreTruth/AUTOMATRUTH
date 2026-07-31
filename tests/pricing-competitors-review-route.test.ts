import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn(() => false) }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  pricingCompetitorUpdateMany,
  pricingProductResultFindUnique,
  pricingProductResultUpdate,
  productReviewUpdate,
  transaction
} = vi.hoisted(() => ({
  pricingCompetitorUpdateMany: vi.fn(),
  pricingProductResultFindUnique: vi.fn(),
  pricingProductResultUpdate: vi.fn(),
  productReviewUpdate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: transaction,
    pricingCompetitor: { updateMany: pricingCompetitorUpdateMany },
    pricingProductResult: {
      findUnique: pricingProductResultFindUnique,
      update: pricingProductResultUpdate
    },
    productReview: { update: productReviewUpdate }
  }
}));

import { POST } from "@/app/api/pricing/competitors/review/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "u1", email: "u@x", role: "operador" };
const project = { id: "p1", ownerId: "u1" };
const pricingRun = { id: "run-1", userId: "u1", projectId: "p1", project };

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/competitors/review", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  pricingCompetitorUpdateMany.mockReset();
  pricingProductResultFindUnique.mockReset();
  pricingProductResultUpdate.mockReset();
  productReviewUpdate.mockReset();
  transaction.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as any);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  transaction.mockResolvedValue([]);
  pricingProductResultUpdate.mockResolvedValue({ id: "r1" });
  productReviewUpdate.mockResolvedValue({ id: "pr1" });
});

describe("POST /api/pricing/competitors/review", () => {
  it("revisao de rodada de projeto sincroniza media, preco, frete, taxa e data no ProductReview", async () => {
    pricingProductResultFindUnique.mockResolvedValue({
      id: "r1",
      productReviewId: "pr1",
      currentPrice: 120,
      suggestedPrice: 120,
      shippingCostAmount: 20,
      marketplaceFeePercent: 12,
      pricingRun,
      competitors: [{ id: "c1", price: 100 }]
    });

    const response = await POST(request({ productResultId: "r1", validCompetitorIds: ["c1"] }));

    expect(response.status).toBe(200);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: {
        mlSuggestedPrice: 120,
        mlCompetitorAverage: 100,
        mlShippingCost: 20,
        mlFeePercent: 12,
        mlPricedAt: expect.any(Date)
      }
    });
  });

  it("revisao de resultado avulso nao atualiza um ProductReview", async () => {
    pricingProductResultFindUnique.mockResolvedValue({
      id: "r1",
      productReviewId: null,
      currentPrice: 120,
      suggestedPrice: 120,
      pricingRun: { ...pricingRun, projectId: null, project: null },
      competitors: [{ id: "c1", price: 100 }]
    });

    const response = await POST(request({ productResultId: "r1", validCompetitorIds: ["c1"] }));

    expect(response.status).toBe(200);
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it.each([
    {
      suggestedPrice: null,
      shippingCostAmount: null,
      marketplaceFeePercent: null
    },
    {}
  ])("revisao sem preco, frete ou taxa novos preserva esses campos no ProductReview", async (pricingFields) => {
    pricingProductResultFindUnique.mockResolvedValue({
      id: "r1",
      productReviewId: "pr1",
      currentPrice: 120,
      pricingRun,
      competitors: [{ id: "c1", price: 100 }],
      ...pricingFields
    });

    const response = await POST(request({ productResultId: "r1", validCompetitorIds: ["c1"] }));

    expect(response.status).toBe(200);
    expect(productReviewUpdate).toHaveBeenCalledTimes(1);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: {
        mlCompetitorAverage: 100,
        mlPricedAt: expect.any(Date)
      }
    });
  });

  it("nega resultado de outro projeto antes de qualquer escrita", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    pricingProductResultFindUnique.mockResolvedValue({
      id: "r1",
      productReviewId: "pr1",
      currentPrice: 120,
      suggestedPrice: 120,
      pricingRun: {
        ...pricingRun,
        project: { id: "p2", ownerId: "outro-usuario" }
      },
      competitors: [{ id: "c1", price: 100 }]
    });

    const response = await POST(request({ productResultId: "r1", validCompetitorIds: ["c1"] }));

    expect(response.status).toBe(404);
    expect(transaction).not.toHaveBeenCalled();
    expect(pricingCompetitorUpdateMany).not.toHaveBeenCalled();
    expect(pricingProductResultUpdate).not.toHaveBeenCalled();
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });
});
