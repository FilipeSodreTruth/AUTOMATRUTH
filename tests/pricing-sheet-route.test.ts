import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique, pricingProductResultFindMany } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  pricingProductResultFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    pricingProductResult: { findMany: pricingProductResultFindMany }
  }
}));

import { GET } from "@/app/api/projects/[id]/pricing-sheet/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

describe("GET /api/projects/[id]/pricing-sheet", () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador" } as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue({ id: "p1", name: "Projeto" });
    pricingProductResultFindMany.mockResolvedValue([]);
  });

  it("nao corta o historico antes de deduplicar todos os produtos", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "p1" }) });

    expect(response.status).toBe(200);
    expect(pricingProductResultFindMany).toHaveBeenCalledTimes(3);
    for (const [query] of pricingProductResultFindMany.mock.calls) {
      expect(query).not.toHaveProperty("take");
    }
  });
});
