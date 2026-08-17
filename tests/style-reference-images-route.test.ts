import { describe, it, expect, vi, beforeEach } from "vitest";

const { productFindUnique, projectFindUnique, imageFindMany, imageUpsert, imageFindUniqueSingle, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  imageFindMany: vi.fn(),
  imageUpsert: vi.fn(),
  imageFindUniqueSingle: vi.fn(),
  imageDeleteMany: vi.fn(),
}));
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

import { POST, DELETE } from "@/app/api/products/[id]/style-reference-images/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";

const params = { params: Promise.resolve({ id: "p1" }) };

function uploadRequest(file: File) {
  const form = new FormData();
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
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
});
