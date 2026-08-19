import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, projectFindUnique, imageFindMany, imageUpsert, imageFindUniqueSingle, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  imageFindMany: vi.fn(),
  imageUpsert: vi.fn(),
  imageFindUniqueSingle: vi.fn(),
  imageDeleteMany: vi.fn(),
}));
// Rota em standby (lib/feature-flags.ts): estes testes cobrem a logica real da
// rota, entao ligam a flag (com ela desligada o POST responde 404 antes de tudo).
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: true }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    project: { findUnique: projectFindUnique },
    productImage: { findMany: imageFindMany, upsert: imageUpsert, findUnique: imageFindUniqueSingle, deleteMany: imageDeleteMany },
  },
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn(), deleteImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes: vi.fn(), normalizeImageUrl: (u: string) => u }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));

import { POST, DELETE } from "@/app/api/products/[id]/style-reference-images/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes } from "@/lib/image-rehost";
import { gateProjectMutation } from "@/lib/client-gate";

const params = { params: Promise.resolve({ id: "p1" }) };

function uploadRequest(file: File) {
  const form = new FormData();
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}

function urlRequest(url: string) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", email: "op@x.com", role: "admin" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
  projectFindUnique.mockResolvedValue({ ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  imageFindMany.mockResolvedValue([]);
  imageUpsert.mockResolvedValue({ id: "img1" });
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/x.jpg" });
  vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
});

describe("POST /api/products/[id]/style-reference-images", () => {
  it("sem imagens existentes, usa o slot 5-referencia-1", async () => {
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/x.jpg" }),
      })
    );
  });

  it("com 5-referencia-1 ja ocupado (generating), usa 6-referencia-2", async () => {
    imageFindMany.mockResolvedValue([{ slot: "5-referencia-1", status: "generating" }]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("6-referencia-2");
  });

  it("com os 2 slots ocupados, devolve 400 sem chamar upload", async () => {
    imageFindMany.mockResolvedValue([
      { slot: "5-referencia-1", status: "pending_review" },
      { slot: "6-referencia-2", status: "approved" },
    ]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("slot rejeitado conta como livre (pode subir uma referencia nova)", async () => {
    imageFindMany.mockResolvedValue([{ slot: "5-referencia-1", status: "rejected" }]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
  });

  it("slot com erro de extracao conta como livre (pode subir uma referencia nova)", async () => {
    imageFindMany.mockResolvedValue([{ slot: "5-referencia-1", status: "error" }]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
  });

  it("aceita link (JSON): baixa a imagem e usa o slot livre", async () => {
    const res = await POST(urlRequest("https://exemplo.com/foto.jpg"), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
    expect(fetchImageBytes).toHaveBeenCalledWith("https://exemplo.com/foto.jpg");
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/x.jpg" }),
      })
    );
  });

  it("link invalido (nao http/https): devolve 400 sem baixar", async () => {
    const res = await POST(urlRequest("nao-e-um-link"), params);
    expect(res.status).toBe(400);
    expect(fetchImageBytes).not.toHaveBeenCalled();
  });

  it("link que nao consegue baixar: devolve 400", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue(null);
    const res = await POST(urlRequest("https://exemplo.com/foto.jpg"), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem subir imagem", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(
      NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 })
    );
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(uploadImage).not.toHaveBeenCalled();
    expect(imageUpsert).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/products/[id]/style-reference-images", () => {
  it("remove a linha e apaga o arquivo gerado do Storage quando existe", async () => {
    imageFindUniqueSingle.mockResolvedValue({ storagePath: "proj1/p1/5-referencia-1.png" });
    const res = await DELETE(
      new Request("http://localhost/api", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: "5-referencia-1" }) }),
      params
    );
    expect(res.status).toBe(200);
    expect(deleteImage).toHaveBeenCalledWith("proj1/p1/5-referencia-1.png");
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "5-referencia-1" } });
  });

  it("slot invalido devolve 400", async () => {
    const res = await DELETE(
      new Request("http://localhost/api", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: "2-especificacoes" }) }),
      params
    );
    expect(res.status).toBe(400);
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem remover", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(
      NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 })
    );
    const res = await DELETE(
      new Request("http://localhost/api", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: "5-referencia-1" }) }),
      params
    );
    expect(res.status).toBe(403);
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });
});
