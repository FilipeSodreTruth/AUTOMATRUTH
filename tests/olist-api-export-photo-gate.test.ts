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
vi.mock("@/lib/olist-client", () => ({ getOlistConnectionStatus: vi.fn().mockResolvedValue({ connected: true }) }));
vi.mock("@/lib/olist-products", () => ({
  resolveOlistBrandId: vi.fn(), setOlistStock: vi.fn(), upsertOlistProduct: vi.fn()
}));
vi.mock("@/lib/olist-api-export", () => ({ buildOlistProductPayload: vi.fn().mockReturnValue({ payload: { sku: "SKU1" }, marcaNome: null }) }));
// Feature em standby (ver lib/feature-flags.ts) - liga a flag pra continuar
// testando o gate de fotos de verdade.

import { GET, POST } from "@/app/api/export/olist-api/route";

const project = { id: "proj1", erp: "olist", baseOnly: false, requiresFullImageSet: true };

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1", role: "admin" });
  getCurrentProject.mockResolvedValue(project);
  productFindMany.mockResolvedValue([]);
});

function postBody(body: unknown) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("POST /api/export/olist-api - gate de fotos", () => {
  it("encaminha as fotos das variações para sincronização no Olist", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", images: [],
      ownImages: JSON.stringify(["https://cdn/pai.jpg"])
    });
    const { buildOlistProductPayload } = await import("@/lib/olist-api-export");
    vi.mocked(buildOlistProductPayload).mockReturnValueOnce({
      payload: { sku: "SKU1" }, marcaNome: null,
      variationImages: [{ sku: "SKU1-B", links: ["https://cdn/filho.jpg"] }]
    } as never);
    const { upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({ ok: true, olistId: 88, action: "updated" });

    const data = await (await POST(postBody({ productId: "p1" }))).json();

    expect(data.ok).toBe(true);
    expect(upsertOlistProduct).toHaveBeenCalledWith(
      { sku: "SKU1" }, "update", "proj1", undefined, undefined,
      [{ sku: "SKU1-B", links: ["https://cdn/filho.jpg"] }]
    );
  });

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
    const { upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({ ok: true, olistId: "o1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it("projeto sem requiresFullImageSet (antigo): nunca bloqueia por foto", async () => {
    getCurrentProject.mockResolvedValue({ ...project, requiresFullImageSet: false });
    productFindFirst.mockResolvedValue({ id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null, images: [] });
    const { upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({ ok: true, olistId: "o1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it("ownImages preenchido ('ja tenho minhas fotos'): satisfaz o gate mesmo sem nenhuma ProductImage", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null, images: [],
      ownImages: JSON.stringify(["https://cdn/own1.jpg"])
    });
    const { upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({ ok: true, olistId: "o1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it("encaminha o olistProductId persistido para validacao no upsert", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1",
      sku: "SKU1",
      originalName: "Produto X",
      stock: 1,
      olistProductId: "88",
      category: null,
      images: [],
      ownImages: JSON.stringify(["https://cdn/own1.jpg"])
    });
    const { upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({ ok: true, olistId: 88, action: "updated" } as never);

    await POST(postBody({ productId: "p1" }));

    expect(upsertOlistProduct).toHaveBeenCalledWith(
      expect.objectContaining({ sku: "SKU1" }),
      "update",
      "proj1",
      88,
      undefined,
      []
    );
  });

  it("nao resolve marca antes do upsert validar o produto", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1",
      sku: "SKU1",
      originalName: "Produto X",
      stock: 1,
      olistProductId: null,
      category: null,
      images: [],
      ownImages: JSON.stringify(["https://cdn/own1.jpg"])
    });
    const { buildOlistProductPayload } = await import("@/lib/olist-api-export");
    vi.mocked(buildOlistProductPayload).mockReturnValueOnce({
      payload: { sku: "SKU1" },
      marcaNome: "Marca Segura"
    } as never);
    const { resolveOlistBrandId, upsertOlistProduct } = await import("@/lib/olist-products");
    vi.mocked(upsertOlistProduct).mockResolvedValue({
      ok: false,
      action: "updated",
      error: "produto bloqueado"
    });

    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();

    expect(data.ok).toBe(false);
    expect(resolveOlistBrandId).not.toHaveBeenCalled();
    expect(upsertOlistProduct).toHaveBeenCalledWith(
      expect.objectContaining({ sku: "SKU1" }),
      "update",
      "proj1",
      undefined,
      "Marca Segura",
      []
    );
  });
});

describe("GET /api/export/olist-api - gate de fotos", () => {
  it("devolve TODO produto elegivel, sem filtrar os bloqueados - cada um leva missingImages", async () => {
    productFindMany.mockResolvedValue([
      { id: "p1", originalName: "Completo", sku: "S1", ownImages: null, category: null, images: [
        "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"
      ].map((slot) => ({ slot, status: "approved", publicUrl: "https://x/" + slot })) },
      { id: "p2", originalName: "Sem fotos", sku: "S2", ownImages: null, category: null, images: [] }
    ]);
    const res = await GET();
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.products).toHaveLength(2);
    expect(data.products.find((p: { id: string }) => p.id === "p1").missingImages).toBeNull();
    expect(data.products.find((p: { id: string }) => p.id === "p2").missingImages).toEqual([
      "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"
    ]);
  });
});
