import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, projectFindUnique, categoryFindUnique, imageUpsert, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), projectFindUnique: vi.fn(), categoryFindUnique: vi.fn(),
  imageUpsert: vi.fn(), imageDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (fn: any) => fn({productImage:{upsert:imageUpsert,findUnique:async()=>null}}),
    productReview: { findUnique: productFindUnique, update: vi.fn() },
    project: { findUnique: projectFindUnique },
    productCategory: { findUnique: categoryFindUnique },
    productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany }
  }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));

import { PATCH } from "@/app/api/products/[id]/category/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";

const params = { params: Promise.resolve({ id: "p1" }) };
function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  imageUpsert.mockResolvedValue({ id: "img1" });
});

describe("PATCH /api/products/[id]/category", () => {
  it("categoria com as 2 fotos: cria/atualiza os slots 5/6 como queued (na fila do robo)", async () => {
    categoryFindUnique.mockResolvedValue({
      id: "cat1", projectId: "proj1", needsExtraPhotos: true,
      referencePhoto1Url: "https://cdn/1.jpg", referencePhoto2Url: "https://cdn/2.jpg"
    });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(200);
    expect(imageUpsert).toHaveBeenCalledTimes(2);
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
        create: expect.objectContaining({ status: "queued", styleReferenceUrl: "https://cdn/1.jpg" })
      })
    );
  });

  it("categoria needsExtraPhotos=false: remove os slots 5/6, nao cria nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(200);
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });

  it("categoria de outro projeto: 400, nao mexe em nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro", needsExtraPhotos: true, referencePhoto1Url: "x", referencePhoto2Url: "y" });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(400);
    expect(imageUpsert).not.toHaveBeenCalled();
  });

  it("categoryId null: limpa a categoria e remove os slots 5/6", async () => {
    const res = await PATCH(body({ categoryId: null }), params);
    expect(res.status).toBe(200);
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });

  it("trocar de categoria sempre desliga o modo manual (exclusao mutua)", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    await PATCH(body({ categoryId: "cat1" }), params);
    const { prisma } = await import("@/lib/prisma");
    expect(prisma.productReview.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1", manualReferenceMode: false } });
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem tocar em nada", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await PATCH(body({ categoryId: null }), params);
    expect(res.status).toBe(403);
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });

  it("usuario role cliente: 403, nao consulta nem toca em nada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await PATCH(body({ categoryId: null }), params);
    expect(res.status).toBe(403);
    expect(productFindUnique).not.toHaveBeenCalled();
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });
});
