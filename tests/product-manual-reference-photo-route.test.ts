import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate }, project: { findUnique: projectFindUnique } }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ rehostImageUrl: vi.fn(), normalizeImageUrl: (u: string) => u }));
const { upsertReferenceSlot } = vi.hoisted(() => ({ upsertReferenceSlot: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ upsertReferenceSlot }));

import { POST } from "@/app/api/products/[id]/manual-reference-photo/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { rehostImageUrl } from "@/lib/image-rehost";

const params = { params: Promise.resolve({ id: "p1" }) };

function uploadRequest(slot: number, file: File) {
  const form = new FormData();
  form.append("slot", String(slot));
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}
function urlRequest(slot: number, url: string) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot, url }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferenceMode: true });
  vi.mocked(rehostImageUrl).mockResolvedValue("https://cdn/manual1.jpg");
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/manual1.jpg" } as never);
});

describe("POST /api/products/[id]/manual-reference-photo", () => {
  it("upload de arquivo no slot 1: sobe, grava manualReferencePhoto1Url, upserta o slot 5", async () => {
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferencePhoto1Url: "https://cdn/manual1.jpg" } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/manual1.jpg");
  });

  it("upload de arquivo no slot 2: grava manualReferencePhoto2Url, upserta o slot 6", async () => {
    const res = await POST(uploadRequest(2, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferencePhoto2Url: "https://cdn/manual1.jpg" } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2", "https://cdn/manual1.jpg");
  });

  // Link LIVRE, de qualquer site: a referencia de estilo e o anuncio de OUTRO
  // produto, entao exigir que a foto pertencesse ao anuncio deste nunca fez sentido
  // (regra removida em 2026-08-26).
  it("link de qualquer site: re-hospeda, grava e upserta", async () => {
    const res = await POST(urlRequest(1, "https://outro-site.com/anuncio-bonito.jpg"), params);
    expect(res.status).toBe(200);
    expect(rehostImageUrl).toHaveBeenCalledWith("https://outro-site.com/anuncio-bonito.jpg", expect.stringContaining("proj1/p1/manual-reference-1-"));
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/manual1.jpg");
  });

  // Antes de 2026-09-09 o rehost caia no proprio link quando nao conseguia
  // baixar - e essa URL crua (pagina do ML, link assinado expirado) ia parar no
  // banco e depois no otimizador do Next, gerando 403/timeout em producao.
  it("link que nao da para validar como imagem: responde 400 sem persistir", async () => {
    vi.mocked(rehostImageUrl).mockResolvedValue(null);
    const res = await POST(urlRequest(2, "https://www.mercadolivre.com.br/produto/up/MLBU1"), params);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(productUpdate).not.toHaveBeenCalled();
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("aceita o nome antigo sourceUrl (aba aberta com o payload velho)", async () => {
    const req = new Request("http://localhost/api", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ slot: 1, sourceUrl: "https://outro-site.com/x.jpg" })
    });
    expect((await POST(req, params)).status).toBe(200);
    expect(rehostImageUrl).toHaveBeenCalledWith("https://outro-site.com/x.jpg", expect.any(String));
  });

  it("texto que nao e link http: 400, nem tenta re-hospedar", async () => {
    const res = await POST(urlRequest(1, "foto.jpg"), params);
    expect(res.status).toBe(400);
    expect(rehostImageUrl).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("slot invalido: 400, nao sobe nada", async () => {
    const res = await POST(uploadRequest(3, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("produto fora do modo manual: 400, nao sobe nada", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferenceMode: false });
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem subir nada", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("usuario role cliente: 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(productFindUnique).not.toHaveBeenCalled();
  });
});

it("troca explicitamente uma única referência sem alterar a categoria ou o outro slot", async () => {
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferenceMode: false });
  const request = new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: 1, url: "https://cdn/new.jpg", replaceReference: true }) });
  expect((await POST(request, params)).status).toBe(200);
  expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/manual1.jpg");
  expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferencePhoto1Url: "https://cdn/manual1.jpg" } });
});
