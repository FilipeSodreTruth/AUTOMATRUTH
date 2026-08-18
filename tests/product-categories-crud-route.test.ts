import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
const { gateProjectMutation } = vi.hoisted(() => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation }));
const { projectFindUnique, categoryFindMany, categoryCreate, categoryUpdate, categoryDeleteMany, categoryFindUnique } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(), categoryFindMany: vi.fn(), categoryCreate: vi.fn(),
  categoryUpdate: vi.fn(), categoryDeleteMany: vi.fn(), categoryFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productCategory: { findMany: categoryFindMany, create: categoryCreate, update: categoryUpdate, deleteMany: categoryDeleteMany, findUnique: categoryFindUnique }
  }
}));

import { GET, POST } from "@/app/api/projects/[id]/categories/route";
import { PATCH, DELETE } from "@/app/api/projects/[id]/categories/[categoryId]/route";

const params = { params: Promise.resolve({ id: "proj1" }) };
const catParams = { params: Promise.resolve({ id: "proj1", categoryId: "cat1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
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

  it("apaga a categoria (produtos ficam sem categoria via onDelete SetNull)", async () => {
    categoryDeleteMany.mockResolvedValue({ count: 1 });
    const res = await DELETE(new Request("http://localhost/api", { method: "DELETE" }), catParams);
    expect(res.status).toBe(200);
    expect(categoryDeleteMany).toHaveBeenCalledWith({ where: { id: "cat1" } });
  });
});
