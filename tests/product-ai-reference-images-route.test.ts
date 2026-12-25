import { describe, it, expect, vi, beforeEach } from "vitest";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique, update: productUpdate },
    project: { findUnique: projectFindUnique }
  }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes: vi.fn(), normalizeImageUrl: (u: string) => u }));

import { POST } from "@/app/api/products/[id]/ai-reference-images/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";
import { fetchImageBytes } from "@/lib/image-rehost";
import { normalizeForUpload } from "@/lib/image-normalize";
import { uploadImage } from "@/lib/supabase-storage";

const params = { params: Promise.resolve({ id: "p1" }) };
const jsonRequest = (url: string) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url })
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", email: "u@x.com", role: "admin" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", aiReferenceImages: null });
  productUpdate.mockResolvedValue({ id: "p1" });
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/rehosted.png" } as never);
});

describe("POST /api/products/[id]/ai-reference-images", () => {
  it('recebe multipart de 11 MiB sem truncar a imagem', async () => {
    const form = new FormData();
    form.append('files', new File([new Uint8Array(11 * 1024 * 1024)], 'foto.jpg', { type: 'image/jpeg' }));
    const res = await POST(new Request('http://localhost/api', { method: 'POST', body: form }), params);
    expect(res.status).toBe(200);
    expect(vi.mocked(normalizeForUpload).mock.calls[0][0].byteLength).toBe(11 * 1024 * 1024);
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ aiReferenceSource: 'own' }) }));
  });
  it('recusa foto acima de 50 MiB com 413 sem hospedar ou alterar referências', async () => {
    const form = new FormData();
    form.append('files', new File([new Uint8Array(51 * 1024 * 1024)], 'foto.jpg', { type: 'image/jpeg' }));
    const encoded = new Response(form);
    const res = await POST(new Request('http://localhost/api', {
      method: 'POST', headers: encoded.headers, body: await encoded.arrayBuffer()
    }), params);
    expect(res.status).toBe(413);
    expect(uploadImage).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
  });
  it("link que nao baixa: responde 400 sem alterar as referencias", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue(null);
    const res = await POST(jsonRequest("https://www.mercadolivre.com.br/item/up/MLBU1"), params);
    expect(res.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("imagem valida: normaliza, re-hospeda e persiste somente a URL do Storage", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    const res = await POST(jsonRequest("https://cdn.example.com/foto.jpg"), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ aiReferenceImages: JSON.stringify(["https://cdn/rehosted.png"]) })
    }));
  });

  it("so alternar a fonte (sem url) continua funcionando", async () => {
    const req = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "own" })
    });
    const res = await POST(req, params);
    expect(res.status).toBe(200);
    expect(fetchImageBytes).not.toHaveBeenCalled();
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ aiReferenceSource: "own" })
    }));
  });
});
