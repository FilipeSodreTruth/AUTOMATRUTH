import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { productFindUnique, productUpdate } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  productUpdate: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate } }
}));

import { PATCH } from "@/app/api/products/[id]/pricing-listing-type/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const context = { params: Promise.resolve({ id: "p1" }) };
const user = { id: "u1", email: "u@x", name: null, role: "operador", theme: null };

function request(body: unknown) {
  return new Request("http://localhost/api/products/p1/pricing-listing-type", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  productFindUnique.mockReset();
  productUpdate.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as any);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue({ id: "p1", project: { ownerId: "u1" } });
  productUpdate.mockResolvedValue({ id: "p1", pricingListingTypeId: "gold_pro" });
});

describe("PATCH /api/products/[id]/pricing-listing-type", () => {
  it("aceita salvar somente Classico ou Premium para produto acessivel", async () => {
    const response = await PATCH(request({ listingTypeId: "gold_pro" }), context);

    expect(response.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { pricingListingTypeId: "gold_pro" }
    });
  });

  it("rejeita tipo desconhecido sem atualizar o produto", async () => {
    const response = await PATCH(request({ listingTypeId: "free" }), context);

    expect(response.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
  });
});
