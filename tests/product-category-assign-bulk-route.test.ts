import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { getCurrentProject } = vi.hoisted(() => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
const { gateProjectMutation } = vi.hoisted(() => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation }));
const { productFindMany, productUpdateMany, categoryFindUnique } = vi.hoisted(() => ({
  productFindMany: vi.fn(), productUpdateMany: vi.fn(), categoryFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productFindMany, updateMany: productUpdateMany },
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
  gateProjectMutation.mockResolvedValue(null);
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
    expect(productUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ["p1", "p2"] } }, data: { categoryId: "cat1", manualReferenceMode: false } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledTimes(2);
  });

  it("mudar categoria em massa sempre desliga o modo manual dos produtos afetados (exclusao mutua)", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    await POST(body({ productIds: ["p1", "p2"], categoryId: "cat1" }));
    expect(productUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ["p1", "p2"] } }, data: { categoryId: "cat1", manualReferenceMode: false } });
  });

  it("categoryId null limpa a categoria de todos os selecionados", async () => {
    const res = await POST(body({ productIds: ["p1", "p2"], categoryId: null }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(2);
    expect(productUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ["p1", "p2"] } }, data: { categoryId: null, manualReferenceMode: false } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledWith("p1", null);
    expect(categoryFindUnique).not.toHaveBeenCalled();
  });

  it("categoria de outro projeto: 400, nao mexe em nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro", needsExtraPhotos: true, referencePhoto1Url: "x", referencePhoto2Url: "y" });
    const res = await POST(body({ productIds: ["p1"], categoryId: "cat1" }));
    expect(res.status).toBe(400);
    expect(productUpdateMany).not.toHaveBeenCalled();
  });

  it("so aplica aos productIds que realmente pertencem ao projeto atual (produto de outro projeto e ignorado)", async () => {
    productFindMany.mockResolvedValue([{ id: "p1" }]); // p-outro-projeto nao volta da query (where projectId)
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await POST(body({ productIds: ["p1", "p-outro-projeto"], categoryId: "cat1" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(1);
    expect(productUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ["p1"] } }, data: { categoryId: "cat1", manualReferenceMode: false } });
    expect(productUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("cliente nao acessa (403)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(403);
    expect(productUpdateMany).not.toHaveBeenCalled();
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

  it("conta cliente fora de ativa: devolve o 403 do gate sem tocar em nada", async () => {
    gateProjectMutation.mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(403);
    expect(productFindMany).not.toHaveBeenCalled();
    expect(productUpdateMany).not.toHaveBeenCalled();
  });

  it("categoryId nao-string: 400, nao consulta nada", async () => {
    const res = await POST(body({ productIds: ["p1"], categoryId: 123 }));
    expect(res.status).toBe(400);
    expect(productFindMany).not.toHaveBeenCalled();
  });
});
