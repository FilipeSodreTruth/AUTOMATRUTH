import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  pricingCompetitorCreate,
  pricingCompetitorUpdate,
  pricingProductResultFindUnique
} = vi.hoisted(() => ({
  pricingCompetitorCreate: vi.fn(),
  pricingCompetitorUpdate: vi.fn(),
  pricingProductResultFindUnique: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingCompetitor: {
      create: pricingCompetitorCreate,
      update: pricingCompetitorUpdate
    },
    pricingProductResult: { findUnique: pricingProductResultFindUnique }
  }
}));

import { POST } from "@/app/api/pricing/competitors/browser-search/route";

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/competitors/browser-search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  pricingCompetitorCreate.mockReset();
  pricingCompetitorUpdate.mockReset();
  pricingProductResultFindUnique.mockReset();

  pricingCompetitorCreate.mockResolvedValue({ id: "c1" });
  pricingProductResultFindUnique.mockResolvedValue({ id: "r1", competitors: [] });
});

describe("POST /api/pricing/competitors/browser-search", () => {
  it("importacao legada grava category_id apenas no rawData", async () => {
    const card = { id: "MLB1", category_id: "MLB1", price: 10 };

    const response = await POST(request({ productResultId: "r1", competitors: [card] }));

    expect(response.status).toBe(200);
    const data = pricingCompetitorCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      pricingProductResultId: "r1",
      mlItemId: "MLB1",
      price: 10,
      rawData: JSON.stringify(card)
    });
    expect(data).not.toHaveProperty("categoryId");
  });
});
