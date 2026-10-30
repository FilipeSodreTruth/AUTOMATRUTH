import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
const { gateProjectMutation } = vi.hoisted(() => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation }));
const { projectFindUnique, categoryFindUnique, categoryUpdate, productFindMany, productFindUnique, productUpdate, imageUpsert, imageDeleteMany } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(), categoryFindUnique: vi.fn(), categoryUpdate: vi.fn(),
  productFindMany: vi.fn(), productFindUnique: vi.fn(), productUpdate: vi.fn(), imageUpsert: vi.fn(), imageDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (fn: any) => fn({productImage:{upsert:imageUpsert,findUnique:async()=>null}}),
    project: { findUnique: projectFindUnique },
    productCategory: { findUnique: categoryFindUnique, update: categoryUpdate },
    productReview: { findMany: productFindMany, update: productUpdate, findUnique: productFindUnique },
    productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany }
  }
}));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes: vi.fn(), normalizeImageUrl: (u: string) => u }));

import { POST } from "@/app/api/projects/[id]/categories/[categoryId]/photo/route";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes } from "@/lib/image-rehost";

const params = { params: Promise.resolve({ id: "proj1", categoryId: "cat1" }) };

beforeEach(() => {
  productFindUnique.mockResolvedValue({ project: { owner: { clientAccountId: null } } });
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: true, referencePhoto1Url: "https://cdn/old1.jpg", referencePhoto2Url: "https://cdn/old2.jpg" });
  categoryUpdate.mockResolvedValue({ id: "cat1" });
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/new1.jpg" } as never);
  productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
});

function uploadRequest(slot: number, file: File) {
  const form = new FormData();
  form.append("slot", String(slot));
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}

describe("POST /api/projects/[id]/categories/[categoryId]/photo", () => {
  it("sobe a foto do slot 1, atualiza a categoria e regenera 5/6 de todos os produtos dela", async () => {
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(categoryUpdate).toHaveBeenCalledWith({ where: { id: "cat1" }, data: { referencePhoto1Url: "https://cdn/new1.jpg" } });
    expect(imageUpsert).toHaveBeenCalledTimes(4); // 2 produtos x 2 slots
  });

  it("slot invalido (nao 1 nem 2): 400", async () => {
    const res = await POST(uploadRequest(3, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("slot invalido via URL: 400 SEM baixar a URL informada (valida antes de qualquer fetch de rede)", async () => {
    const res = await POST(
      new Request("http://localhost/api", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot: 9, url: "https://exemplo.com/foto.jpg" })
      }),
      params
    );
    expect(res.status).toBe(400);
    expect(fetchImageBytes).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem subir foto nem regenerar nada", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(uploadImage).not.toHaveBeenCalled();
    expect(categoryUpdate).not.toHaveBeenCalled();
    expect(imageUpsert).not.toHaveBeenCalled();
  });
});
