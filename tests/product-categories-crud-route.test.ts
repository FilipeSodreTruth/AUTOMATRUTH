import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
const { gateProjectMutation } = vi.hoisted(() => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation }));
const {
  projectFindUnique, categoryFindMany, categoryCreate, categoryUpdate, categoryDeleteMany, categoryFindUnique,
  productFindMany, productFindUnique, imageUpsert, imageDeleteMany
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(), categoryFindMany: vi.fn(), categoryCreate: vi.fn(),
  categoryUpdate: vi.fn(), categoryDeleteMany: vi.fn(), categoryFindUnique: vi.fn(),
  productFindMany: vi.fn(), productFindUnique: vi.fn(), imageUpsert: vi.fn(), imageDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (fn: any) => fn({productImage:{upsert:imageUpsert,findUnique:async()=>null}}),
    project: { findUnique: projectFindUnique },
    productCategory: { findMany: categoryFindMany, create: categoryCreate, update: categoryUpdate, deleteMany: categoryDeleteMany, findUnique: categoryFindUnique },
    productReview: { findMany: productFindMany, findUnique: productFindUnique },
    productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany }
  }
}));

import { GET, POST } from "@/app/api/projects/[id]/categories/route";
import { PATCH, DELETE } from "@/app/api/projects/[id]/categories/[categoryId]/route";

const params = { params: Promise.resolve({ id: "proj1" }) };
const catParams = { params: Promise.resolve({ id: "proj1", categoryId: "cat1" }) };

beforeEach(() => {
  productFindUnique.mockResolvedValue({ project: { owner: { clientAccountId: null } } });
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  productFindMany.mockResolvedValue([]);
});

describe("GET/POST /api/projects/[id]/categories", () => {
  it("lista as categorias do projeto com contagem de produtos", async () => {
    categoryFindMany.mockResolvedValue([{ id: "cat1", name: "Iluminacao", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null, _count: { products: 3 } }]);
    const res = await GET(new Request("http://localhost/api"), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.categories[0].productCount).toBe(3);
  });

  it("cliente nao acessa (403)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await GET(new Request("http://localhost/api"), params);
    expect(res.status).toBe(403);
  });

  it("cria categoria com o nome informado", async () => {
    categoryCreate.mockResolvedValue({ id: "cat2", name: "Cozinha", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await POST(
      new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Cozinha" }) }),
      params
    );
    expect(res.status).toBe(200);
    expect(categoryCreate).toHaveBeenCalledWith({ data: { projectId: "proj1", name: "Cozinha" } });
  });

  it("sem nome, 400", async () => {
    const res = await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "" }) }), params);
    expect(res.status).toBe(400);
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem criar categoria", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await POST(
      new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Cozinha" }) }),
      params
    );
    expect(res.status).toBe(403);
    expect(categoryCreate).not.toHaveBeenCalled();
  });

  it("nome duplicado (violacao @@unique): 409 com mensagem legivel, nao 500 cru", async () => {
    categoryCreate.mockRejectedValue({ code: "P2002" });
    const res = await POST(
      new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Cozinha" }) }),
      params
    );
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.ok).toBe(false);
    expect(data.error).toContain("existe uma categoria");
  });
});

describe("PATCH/DELETE /api/projects/[id]/categories/[categoryId]", () => {
  beforeEach(() => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1" });
  });

  it("renomeia e alterna needsExtraPhotos", async () => {
    categoryUpdate.mockResolvedValue({ id: "cat1", name: "Nova", needsExtraPhotos: false });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Nova", needsExtraPhotos: false }) }),
      catParams
    );
    expect(res.status).toBe(200);
    expect(categoryUpdate).toHaveBeenCalledWith({ where: { id: "cat1" }, data: { name: "Nova", needsExtraPhotos: false } });
  });

  it("categoria de outro projeto: 404", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro" });
    const res = await PATCH(new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" }), catParams);
    expect(res.status).toBe(404);
  });

  it("nome duplicado ao renomear (violacao @@unique): 409 com mensagem legivel", async () => {
    categoryUpdate.mockRejectedValue({ code: "P2002" });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ja existe" }) }),
      catParams
    );
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error).toContain("existe uma categoria");
  });

  it("needsExtraPhotos true->false: sincroniza (remove) os slots 5/6 de todo produto da categoria", async () => {
    categoryUpdate.mockResolvedValue({ id: "cat1", name: "Iluminacao", needsExtraPhotos: false, referencePhoto1Url: "https://cdn/1.jpg", referencePhoto2Url: "https://cdn/2.jpg" });
    productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ needsExtraPhotos: false }) }),
      catParams
    );
    expect(res.status).toBe(200);
    expect(imageDeleteMany).toHaveBeenCalledTimes(2);
    expect(imageUpsert).not.toHaveBeenCalled();
  });

  it("needsExtraPhotos false->true com as 2 fotos ja configuradas: cria os slots 5/6 dos produtos existentes", async () => {
    categoryUpdate.mockResolvedValue({ id: "cat1", name: "Iluminacao", needsExtraPhotos: true, referencePhoto1Url: "https://cdn/1.jpg", referencePhoto2Url: "https://cdn/2.jpg" });
    productFindMany.mockResolvedValue([{ id: "p1" }]);
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ needsExtraPhotos: true }) }),
      catParams
    );
    expect(res.status).toBe(200);
    expect(imageUpsert).toHaveBeenCalledTimes(2);
  });

  it("renomear sem tocar needsExtraPhotos: nao sincroniza slots (nada mudou sobre foto)", async () => {
    categoryUpdate.mockResolvedValue({ id: "cat1", name: "Nova", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Nova" }) }),
      catParams
    );
    expect(res.status).toBe(200);
    expect(productFindMany).not.toHaveBeenCalled();
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });

  it("apaga a categoria (produtos ficam sem categoria via onDelete SetNull) e remove os slots 5/6 deles", async () => {
    categoryDeleteMany.mockResolvedValue({ count: 1 });
    productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    const res = await DELETE(new Request("http://localhost/api", { method: "DELETE" }), catParams);
    expect(res.status).toBe(200);
    expect(categoryDeleteMany).toHaveBeenCalledWith({ where: { id: "cat1" } });
    expect(imageDeleteMany).toHaveBeenCalledTimes(2);
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });
});
