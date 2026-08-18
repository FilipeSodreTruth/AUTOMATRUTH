import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser }));
const { getCurrentProject } = vi.hoisted(() => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
const { productFindFirst, productFindMany } = vi.hoisted(() => ({ productFindFirst: vi.fn(), productFindMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findFirst: productFindFirst, findMany: productFindMany, update: vi.fn().mockResolvedValue({}) },
    webhookLog: { create: vi.fn().mockResolvedValue({}) }
  }
}));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn().mockResolvedValue({ connected: true }) }));
vi.mock("@/lib/bling-products", () => ({
  getBlingVariationIndex: vi.fn(), normAttr: vi.fn(), setBlingStock: vi.fn(), upsertBlingProduct: vi.fn()
}));
vi.mock("@/lib/bling-stock-plan", () => ({ planBlingStock: vi.fn().mockReturnValue([]) }));
vi.mock("@/lib/bling-api-export", () => ({ buildBlingProductPayload: vi.fn().mockReturnValue({ codigo: "SKU1" }) }));

import { POST } from "@/app/api/export/bling-api/route";

const project = { id: "proj1", erp: "bling", baseOnly: false, requiresFullImageSet: true };

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1", role: "admin" });
  getCurrentProject.mockResolvedValue(project);
  productFindMany.mockResolvedValue([]);
});

function postBody(body: unknown) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("POST /api/export/bling-api - gate de fotos", () => {
  it("produto sem categoria e sem as 6 fotos: bloqueia com a lista do que falta", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null,
      images: [{ slot: "1-fundo-branco", status: "approved", publicUrl: "https://x" }]
    });
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(false);
    expect(data.error).toContain("2-especificacoes");
  });

  it("categoria sem needsExtraPhotos, com as 4 aprovadas: segue pro export normal", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: { needsExtraPhotos: false },
      images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((slot) => ({
        slot, status: "approved", publicUrl: "https://x/" + slot
      }))
    });
    const { upsertBlingProduct } = await import("@/lib/bling-products");
    vi.mocked(upsertBlingProduct).mockResolvedValue({ ok: true, blingId: "b1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it("projeto sem requiresFullImageSet (antigo): nunca bloqueia por foto", async () => {
    getCurrentProject.mockResolvedValue({ ...project, requiresFullImageSet: false });
    productFindFirst.mockResolvedValue({ id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null, images: [] });
    const { upsertBlingProduct } = await import("@/lib/bling-products");
    vi.mocked(upsertBlingProduct).mockResolvedValue({ ok: true, blingId: "b1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });
});
