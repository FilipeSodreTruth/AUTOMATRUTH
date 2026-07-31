import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));
vi.mock("@/lib/ml-market", () => ({
  FREE_SHIPPING_THRESHOLD: 79,
  fetchListingFee: vi.fn()
}));

import { POST } from "@/app/api/ranking/opportunity/route";
import { fetchListingFee } from "@/lib/ml-market";
import { getSessionUser } from "@/lib/session";

const user = { id: "u1", role: "operador" };

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/ranking/opportunity", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(fetchListingFee).mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(fetchListingFee)
    .mockResolvedValueOnce({ listingType: "gold_special", saleFeeAmount: 12, percentage: 12, fixedFee: 0 })
    .mockResolvedValueOnce({ listingType: "gold_pro", saleFeeAmount: 18, percentage: 18, fixedFee: 0 });
});

describe("POST /api/ranking/opportunity", () => {
  it("nao infere obrigatoriedade de frete pelo preco sem contexto oficial", async () => {
    const response = await POST(request({ categoryId: "MLB123", price: 150 }));
    const body = await response.json();

    expect(body).not.toHaveProperty("freeShippingMandatory");
    expect(body.shipping).toBeNull();
    expect(body.shippingMessage).toContain("precificacao");
    expect(body.classico).toMatchObject({ commission: 12, net: 138 });
    expect(body.premium).toMatchObject({ commission: 18, net: 132 });
  });
});
