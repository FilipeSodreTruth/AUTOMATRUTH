import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

// Fotos proprias (ownImages) e fotos extras (ProductImage "extra-N" ja approved)
// tambem FINALIZAM o produto - logo as duas rotas precisam do gate de estado
// (antes da escrita) e do debito de cadastro (depois da escrita).
const { productFindUnique, productUpdate, projectFindUnique, imageFindMany, imageCreate } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  productUpdate: vi.fn(),
  projectFindUnique: vi.fn(),
  imageFindMany: vi.fn(),
  imageCreate: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique, update: productUpdate },
    project: { findUnique: projectFindUnique },
    productImage: { findMany: imageFindMany, create: imageCreate },
  },
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn().mockResolvedValue({ publicUrl: "https://cdn/rehosted.png" }) }));
vi.mock("@/lib/image-rehost", () => ({
  fetchImageBytes: vi.fn(),
  normalizeImageUrl: (u: string) => u,
}));
vi.mock("@/lib/image-normalize", () => ({ normalizeUploadedImage: vi.fn(), normalizeMarketplaceSquare: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-consume", () => ({ maybeConsumeCredit: vi.fn() }));

import { POST as ownImagesPOST } from "@/app/api/products/[id]/own-images/route";
import { POST as extraImagesPOST } from "@/app/api/products/[id]/extra-images/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { fetchImageBytes } from "@/lib/image-rehost";
import { normalizeUploadedImage, normalizeMarketplaceSquare } from "@/lib/image-normalize";
import { gateProjectMutation } from "@/lib/client-gate";
import { maybeConsumeCredit } from "@/lib/client-consume";

const params = { params: Promise.resolve({ id: "p1" }) };
const jsonRequest = (url: string) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", email: "cliente@x.com", role: "cliente" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", ownImages: null });
  productUpdate.mockResolvedValue({ id: "p1" });
  projectFindUnique.mockResolvedValue({ ownerId: "u1" });
  imageFindMany.mockResolvedValue([]);
  imageCreate.mockResolvedValue({ id: "img1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(fetchImageBytes).mockResolvedValue(null);
  const normalizada = { bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" };
  vi.mocked(normalizeUploadedImage).mockResolvedValue(normalizada as never);
  vi.mocked(normalizeMarketplaceSquare).mockResolvedValue(normalizada as never);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  vi.mocked(maybeConsumeCredit).mockResolvedValue({ consumed: true });
});

describe("POST /api/products/[id]/own-images", () => {
  it("conta cliente fora de ativa: devolve o 403 do gate sem escrever nem debitar", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(
      NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 })
    );
    const res = await ownImagesPOST(jsonRequest("https://cdn/x.png"), params);
    expect(res.status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(maybeConsumeCredit).not.toHaveBeenCalled();
  });

  // Link que o servidor nao consegue validar como imagem publica (pagina do ML,
  // URL assinada do Bling ja expirada): ate 2026-09-09 virava URL crua no banco
  // e depois 403/timeout no otimizador do Next.
  it("link que nao baixa: responde 400 sem salvar URL crua nem consumir credito", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue(null);
    const res = await ownImagesPOST(jsonRequest("https://orgbling.s3.amazonaws.com/foto-temporaria"), params);
    expect(res.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(maybeConsumeCredit).not.toHaveBeenCalled();
  });

  it("salva a foto e debita o cadastro DEPOIS da escrita", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/png", ext: "png" });
    const res = await ownImagesPOST(jsonRequest("https://cdn/x.png"), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ownImages: JSON.stringify(["https://cdn/rehosted.png"]) })
    }));
    expect(gateProjectMutation).toHaveBeenCalledWith("proj1");
    expect(maybeConsumeCredit).toHaveBeenCalledWith("p1", "cliente@x.com");
    // ordem: gate -> update -> consumo
    expect(vi.mocked(gateProjectMutation).mock.invocationCallOrder[0]).toBeLessThan(
      productUpdate.mock.invocationCallOrder[0]
    );
    expect(productUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(maybeConsumeCredit).mock.invocationCallOrder[0]
    );
  });
});

describe("POST /api/products/[id]/extra-images", () => {
  it.each([['próprias', ownImagesPOST], ['extras', extraImagesPOST]])('upload de fotos %s excessivo não hospeda, escreve ou debita', async (_name, post) => {
    const request = new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(51 * 1024 * 1024) }, body: 'x' });
    const res = await post(request, params);
    expect(res.status).toBe(413);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(imageCreate).not.toHaveBeenCalled();
    expect(maybeConsumeCredit).not.toHaveBeenCalled();
  });
  it("conta cliente fora de ativa: devolve o 403 do gate sem criar imagem nem debitar", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(
      NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 })
    );
    const res = await extraImagesPOST(jsonRequest("https://cdn/x.png"), params);
    expect(res.status).toBe(403);
    expect(imageCreate).not.toHaveBeenCalled();
    expect(maybeConsumeCredit).not.toHaveBeenCalled();
  });

  it("cria a foto extra aprovada e debita o cadastro DEPOIS da escrita", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp", ext: "webp" });
    const res = await extraImagesPOST(jsonRequest("https://cdn/x.webp"), params);
    expect(res.status).toBe(200);
    expect(gateProjectMutation).toHaveBeenCalledWith("proj1");
    expect(maybeConsumeCredit).toHaveBeenCalledWith("p1", "cliente@x.com");
    expect(imageCreate.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(maybeConsumeCredit).mock.invocationCallOrder[0]
    );
  });

  // Link que nao baixa (privado, expirado - ex: URL assinada do Bling) NUNCA pode
  // virar publicUrl guardado cru: ja causou export apagar foto de produto real
  // (o export manda esse link de volta pro Bling, que nao consegue buscar).
  it("link que nao baixa: 400 explicito, sem criar imagem nem debitar", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue(null);
    const res = await extraImagesPOST(jsonRequest("https://expirado/x.jpg"), params);
    expect(res.status).toBe(400);
    expect(imageCreate).not.toHaveBeenCalled();
    expect(maybeConsumeCredit).not.toHaveBeenCalled();
  });
});

it("uma foto extra inválida não vira arquivo WebP de anúncio", async () => {
  vi.mocked(fetchImageBytes).mockResolvedValue({bytes:new Uint8Array([1]), contentType:"image/webp", ext:"webp"});
  vi.mocked(normalizeMarketplaceSquare).mockResolvedValue(null);
  const res = await extraImagesPOST(jsonRequest("https://example.org/item.webp"),params);
  expect(res.status).toBe(422);
  expect(imageCreate).not.toHaveBeenCalled();
});

it("não publica o WebP original quando falha a normalização da foto própria", async () => {
  const invalid = {bytes:new Uint8Array([1]), contentType:"image/webp", ext:"webp"};
  vi.mocked(fetchImageBytes).mockResolvedValue(invalid);
  vi.mocked(normalizeUploadedImage).mockResolvedValue(null);
  const res = await ownImagesPOST(jsonRequest("https://example.org/item.webp"),params);
  expect(res.status).toBe(422);
  expect(productUpdate).not.toHaveBeenCalled();
});
