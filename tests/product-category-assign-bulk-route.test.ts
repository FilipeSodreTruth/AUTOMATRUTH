import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { getCurrentProject } = vi.hoisted(() => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
const { productFindMany, productUpdate, categoryFindUnique } = vi.hoisted(() => ({
  productFindMany: vi.fn(), productUpdate: vi.fn(), categoryFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productFindMany, update: productUpdate },
    productCategory: { findUnique: categoryFindUnique }
  }
}));
const { syncCategoryReferenceSlots } = vi.hoisted(() => ({ syncCategoryReferenceSlots: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ syncCategoryReferenceSlots }));

import { POST } from "@/app/api/products/category/assign-bulk/route";

function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  getCurrentProject.mockResolvedValue({ id: "proj1" });
  productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
  syncCategoryReferenceSlots.mockResolvedValue(undefined);
});

describe("POST /api/products/category/assign-bulk", () => {
  it("aplica a categoria aos produtos do projeto e sincroniza os slots 5/6 de cada um", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: true, referencePhoto1Url: "https://x/1", referencePhoto2Url: "https://x/2" });
    const res = await POST(body({ productIds: ["p1", "p2"], categoryId: "cat1" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(2);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1" } });
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p2" }, data: { categoryId: "cat1" } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledTimes(2);
  });

  it("categoryId null limpa a categoria de todos os selecionados", async () => {
    const res = await POST(body({ productIds: ["p1", "p2"], categoryId: null }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(2);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: null } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledWith("p1", null);
    expect(categoryFindUnique).not.toHaveBeenCalled();
  });

  it("categoria de outro projeto: 400, nao mexe em nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro", needsExtraPhotos: true, referencePhoto1Url: "x", referencePhoto2Url: "y" });
    const res = await POST(body({ productIds: ["p1"], categoryId: "cat1" }));
    expect(res.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("so aplica aos productIds que realmente pertencem ao projeto atual (produto de outro projeto e ignorado)", async () => {
    productFindMany.mockResolvedValue([{ id: "p1" }]); // p-outro-projeto nao volta da query (where projectId)
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await POST(body({ productIds: ["p1", "p-outro-projeto"], categoryId: "cat1" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(1);
    expect(productUpdate).toHaveBeenCalledTimes(1);
  });

  it("cliente nao acessa (403)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("sem projeto selecionado: 400", async () => {
    getCurrentProject.mockResolvedValue(null);
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(400);
  });

  it("sem productIds: 400, nao consulta nada", async () => {
    const res = await POST(body({ productIds: [], categoryId: null }));
    expect(res.status).toBe(400);
    expect(productFindMany).not.toHaveBeenCalled();
  });
});
