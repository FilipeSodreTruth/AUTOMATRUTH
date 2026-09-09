import { describe, it, expect, vi, beforeEach } from "vitest";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate }, project: { findUnique: projectFindUnique } }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ rehostImageUrl: vi.fn(), normalizeImageUrl: (u: string) => u }));

import { POST } from "@/app/api/products/[id]/reference-photo/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { rehostImageUrl } from "@/lib/image-rehost";

const params = { params: Promise.resolve({ id: "p1" }) };

function urlRequest(url: string) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url })
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
});

describe("POST /api/products/[id]/reference-photo", () => {
  it("nao grava a foto de referencia quando o re-host nao valida a origem", async () => {
    vi.mocked(rehostImageUrl).mockResolvedValue(null);
    const res = await POST(urlRequest("https://produto.mercadolivre.com.br/MLB-1"), params);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("grava somente a URL permanente devolvida pelo Storage", async () => {
    vi.mocked(rehostImageUrl).mockResolvedValue("https://project.supabase.co/storage/v1/object/public/product-images/ref.jpg?v=1");
    const res = await POST(urlRequest("https://cdn.example.com/ref.jpg"), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { manualPhotoUrl: "https://project.supabase.co/storage/v1/object/public/product-images/ref.jpg?v=1" }
    }));
  });

  it("texto que nao e link http: 400, nem tenta re-hospedar", async () => {
    const res = await POST(urlRequest("foto.jpg"), params);
    expect(res.status).toBe(400);
    expect(rehostImageUrl).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
  });
});
