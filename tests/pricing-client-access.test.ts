import { describe, expect, it, vi } from "vitest";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { POST as approve } from "@/app/api/pricing/approvals/route";
import { DELETE as revoke } from "@/app/api/pricing/approvals/[id]/route";
import { GET as history } from "@/app/api/pricing/history/route";
import { POST as searchCategory, PUT as setCategory } from "@/app/api/pricing/results/[id]/category/route";
import { PUT as setCost } from "@/app/api/pricing/results/[id]/cost/route";
import { POST as preview } from "@/app/api/projects/[id]/bling-prices/preview/route";
import { POST as push } from "@/app/api/projects/[id]/bling-prices/push/route";
import { GET as stores } from "@/app/api/projects/[id]/bling-stores/route";
import { GET as getConfig } from "@/app/api/projects/[id]/marketplace-config/route";
import { PUT as setConfig } from "@/app/api/projects/[id]/marketplace-config/[marketplace]/route";
import { GET as sheet } from "@/app/api/projects/[id]/pricing-sheet/route";
import { PATCH as listingType } from "@/app/api/products/[id]/pricing-listing-type/route";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
// Nenhuma dessas recusas deve depender de uma consulta ao projeto ou ao produto.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const cliente: SessionUser = {
  id: "u1", email: "cliente@example.com", name: null, role: "cliente", theme: null, clientAccountId: "c1"
};

const rotas = [
  ["POST", "pricing/approvals", approve],
  ["DELETE", "pricing/approvals/1", revoke],
  ["GET", "pricing/history", history],
  ["POST", "pricing/results/1/category", searchCategory],
  ["PUT", "pricing/results/1/category", setCategory],
  ["PUT", "pricing/results/1/cost", setCost],
  ["POST", "projects/1/bling-prices/preview", preview],
  ["POST", "projects/1/bling-prices/push", push],
  ["GET", "projects/1/bling-stores", stores],
  ["GET", "projects/1/marketplace-config", getConfig],
  ["PUT", "projects/1/marketplace-config/shopee", setConfig],
  ["GET", "projects/1/pricing-sheet", sheet],
  ["PATCH", "products/1/pricing-listing-type", listingType]
] as const;

describe.each(rotas)("%s /api/%s", (method, path, handler) => {
  const chamar = () => handler(new Request(`http://localhost/api/${path}`, { method }), {
    params: Promise.resolve({ id: "1", marketplace: "shopee" })
  });

  it("recusa a conta cliente antes de processar a requisição", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(cliente);
    expect((await chamar()).status).toBe(403);
  });

  it("mantém 401 sem sessão", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await chamar()).status).toBe(401);
  });
});
