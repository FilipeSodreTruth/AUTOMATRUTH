import { beforeEach, describe, expect, it, vi } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const {
  sourcingBatchFindFirst,
  sourcingItemFindFirst,
  sourcingItemUpdate,
  sourcingEvidenceUpsert,
  transaction,
  downloadPrivateObject,
  uploadPrivateObject,
  deleteObject
} = vi.hoisted(() => {
  const sourcingBatchFindFirst = vi.fn();
  const sourcingItemFindFirst = vi.fn();
  const sourcingItemUpdate = vi.fn();
  const sourcingEvidenceUpsert = vi.fn();
  const transaction = vi.fn(async (operation: (client: unknown) => Promise<unknown>) =>
    operation({
      sourcingItem: { update: sourcingItemUpdate },
      sourcingEvidence: { upsert: sourcingEvidenceUpsert }
    })
  );
  return {
    sourcingBatchFindFirst,
    sourcingItemFindFirst,
    sourcingItemUpdate,
    sourcingEvidenceUpsert,
    transaction,
    downloadPrivateObject: vi.fn(),
    uploadPrivateObject: vi.fn(),
    deleteObject: vi.fn()
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingBatch: { findFirst: sourcingBatchFindFirst },
    sourcingItem: { findFirst: sourcingItemFindFirst },
    $transaction: transaction
  }
}));
vi.mock("@/lib/supabase-storage", () => ({
  OPPORTUNITY_STORAGE_BUCKET: "opportunity-catalogs",
  downloadPrivateObject,
  uploadPrivateObject,
  deleteObject
}));

import { GET as getSourcePdf } from "@/app/api/opportunities/studies/[id]/source-pdf/route";
import { GET as getPhoto, POST as confirmPhoto } from "@/app/api/opportunities/items/[id]/photo/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { PdfPhotoCropper, normalizeCropSelection } from "@/components/opportunities/PdfPhotoCropper";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const batch = {
  id: "batch-1",
  projectId: project.id,
  userId: admin.id,
  studyType: "catalog_opportunity",
  sourcePdfUrl: "opportunities/project-1/batch-1/source.pdf",
  sourceFileName: "catalogo\r\nX-Evil: yes.csv"
};
const item = {
  id: "item-1",
  batchId: batch.id,
  sourcePage: 3,
  photoStatus: null,
  photoUrl: null,
  batch
};

const truncatedPngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const pngBytes = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
));

describe("PdfPhotoCropper", () => {
  it("normaliza arraste em qualquer direcao para um recorte positivo", () => {
    expect(normalizeCropSelection({ x: 130, y: 90 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 120,
      height: 70
    });
  });

  it("pode ser renderizado no servidor sem executar PDF.js", () => {
    const html = renderToStaticMarkup(createElement(PdfPhotoCropper, {
      studyId: "batch-1",
      itemId: "item-1",
      sourcePage: 3
    }));

    expect(html).toContain("Pagina 3 do catalogo");
    expect(html).toContain("Confirmar recorte");
  });
});

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

type PhotoRequestOptions = {
  confirm?: string | null;
  image?: Blob | string | null;
  page?: string;
  x?: string;
  y?: string;
  width?: string;
  height?: string;
};

function photoRequest(options: PhotoRequestOptions = {}) {
  const form = new FormData();
  const confirm = options.confirm === undefined ? "true" : options.confirm;
  const image = options.image === undefined ? new Blob([pngBytes], { type: "image/png" }) : options.image;
  if (confirm !== null) form.append("confirm", confirm);
  if (image instanceof Blob) form.append("image", image, image.type === "image/jpeg" ? "recorte.jpg" : "recorte.png");
  else if (image !== null) form.append("image", image);
  form.append("page", options.page ?? "3");
  form.append("x", options.x ?? "10");
  form.append("y", options.y ?? "20");
  form.append("width", options.width ?? "120");
  form.append("height", options.height ?? "80");
  return new Request("http://localhost/api/opportunities/items/item-1/photo", { method: "POST", body: form });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  sourcingBatchFindFirst.mockResolvedValue(batch);
  sourcingItemFindFirst.mockResolvedValue(item);
  downloadPrivateObject.mockResolvedValue({ bytes: pngBytes, contentType: "image/png" });
  uploadPrivateObject.mockImplementation(async (_bucket: string, path: string) => ({ path }));
  sourcingItemUpdate.mockResolvedValue({ ...item, photoStatus: "confirmed" });
  sourcingEvidenceUpsert.mockResolvedValue({ id: "evidence-1" });
});

describe("GET /api/opportunities/studies/:id/source-pdf", () => {
  it("exige sessao de administrador e projeto atual", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(400);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it("nao le PDF de estudo fora do projeto ou de outro tipo", async () => {
    sourcingBatchFindFirst.mockResolvedValueOnce(null);

    const response = await getSourcePdf(new Request("http://localhost"), ctx("other"));

    expect(response.status).toBe(404);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it("serve bytes privados do PDF sem cache e com nome inline seguro", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    downloadPrivateObject.mockResolvedValueOnce({ bytes: pdfBytes, contentType: "application/octet-stream" });

    const response = await getSourcePdf(new Request("http://localhost"), ctx(batch.id));

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pdfBytes);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="[^"\r\n]+\.pdf"$/);
    expect(downloadPrivateObject).toHaveBeenCalledWith("opportunity-catalogs", batch.sourcePdfUrl);
  });

  it("falha com seguranca quando o objeto privado nao pode ser lido", async () => {
    downloadPrivateObject.mockRejectedValueOnce(new Error("service-secret: storage offline"));

    const response = await getSourcePdf(new Request("http://localhost"), ctx(batch.id));

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ ok: false, error: "Falha ao carregar o PDF de origem." });
    expect(JSON.stringify(body)).not.toContain("service-secret");
  });
});

describe("POST /api/opportunities/items/:id/photo", () => {
  it("nao confirma foto de item fora do projeto", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce(null);

    const response = await confirmPhoto(photoRequest(), ctx("other"));

    expect(response.status).toBe(404);
    expect(uploadPrivateObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("exige confirm=true antes de armazenar o recorte", async () => {
    const response = await confirmPhoto(photoRequest({ confirm: "false" }), ctx(item.id));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "Confirme explicitamente o recorte." });
    expect(uploadPrivateObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["campo ausente", { image: null }, 400],
    ["campo textual", { image: "nao-arquivo" }, 400],
    ["MIME nao permitido", { image: new Blob([pngBytes], { type: "image/webp" }) }, 400],
    ["arquivo vazio", { image: new Blob([], { type: "image/png" }) }, 400],
    ["PNG sem magic bytes", { image: new Blob(["nao-png"], { type: "image/png" }) }, 400],
    ["PNG truncado", { image: new Blob([truncatedPngBytes], { type: "image/png" }) }, 400],
    ["JPEG sem magic bytes", { image: new Blob(["nao-jpeg"], { type: "image/jpeg" }) }, 400],
    ["acima de 12 MiB", { image: new Blob([pngBytes, new Uint8Array(12_582_913)], { type: "image/png" }) }, 413]
  ] satisfies Array<[string, PhotoRequestOptions, number]>)("rejeita imagem invalida: %s", async (_label, options, status) => {
    const response = await confirmPhoto(photoRequest(options), ctx(item.id));

    expect(response.status).toBe(status);
    expect(uploadPrivateObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["pagina diferente", { page: "2" }],
    ["pagina fracionaria", { page: "3.5" }],
    ["x zero", { x: "0" }],
    ["y negativo", { y: "-1" }],
    ["largura infinita", { width: "Infinity" }],
    ["altura vazia", { height: "" }]
  ] satisfies Array<[string, PhotoRequestOptions]>)("rejeita metadado de recorte invalido: %s", async (_label, options) => {
    const response = await confirmPhoto(photoRequest(options), ctx(item.id));

    expect(response.status).toBe(400);
    expect(uploadPrivateObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("salva recorte privado e evidencia imutavel somente com confirm=true", async () => {
    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      photoUrl: "/api/opportunities/items/item-1/photo",
      photoStatus: "confirmed"
    });
    const storagePath = "opportunities/project-1/batch-1/items/item-1.png";
    expect(uploadPrivateObject).toHaveBeenCalledWith(
      "opportunity-catalogs",
      storagePath,
      expect.any(Uint8Array),
      "image/png"
    );
    expect(sourcingItemUpdate).toHaveBeenCalledWith({
      where: { id: item.id },
      data: {
        photoUrl: "/api/opportunities/items/item-1/photo",
        photoStatus: "confirmed"
      }
    });
    const evidence = sourcingEvidenceUpsert.mock.calls[0][0];
    expect(evidence.where.batchId_evidenceKey_contentHash).toEqual({
      batchId: batch.id,
      evidenceKey: "catalog-photo:item-1",
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/)
    });
    expect(evidence.update).toEqual({});
    expect(evidence.create).toMatchObject({
      batchId: batch.id,
      itemId: item.id,
      source: "catalog",
      evidenceKey: "catalog-photo:item-1",
      visualUrl: "/api/opportunities/items/item-1/photo",
      contentHash: evidence.where.batchId_evidenceKey_contentHash.contentHash,
      capturedAt: expect.any(Date)
    });
    expect(JSON.parse(evidence.create.rawPayload)).toEqual({
      crop: { page: 3, x: 10, y: 20, width: 120, height: 80 },
      storagePath,
      photoUrl: "/api/opportunities/items/item-1/photo",
      contentType: "image/png"
    });
    expect(uploadPrivateObject.mock.invocationCallOrder[0]).toBeLessThan(transaction.mock.invocationCallOrder[0]);
  });

  it("repetir a mesma confirmacao reutiliza a chave unica da evidencia", async () => {
    await confirmPhoto(photoRequest(), ctx(item.id));
    await confirmPhoto(photoRequest(), ctx(item.id));

    const first = sourcingEvidenceUpsert.mock.calls[0][0];
    const second = sourcingEvidenceUpsert.mock.calls[1][0];
    expect(second.where).toEqual(first.where);
    expect(second.create.rawPayload).toBe(first.create.rawPayload);
  });

  it("nao persiste quando o upload privado falha", async () => {
    uploadPrivateObject.mockRejectedValueOnce(new Error("storage offline"));

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(502);
    expect(transaction).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("remove exatamente o recorte quando a transacao falha", async () => {
    transaction.mockRejectedValueOnce(new Error("database offline"));

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(500);
    expect(deleteObject).toHaveBeenCalledWith(
      "opportunities/project-1/batch-1/items/item-1.png",
      "opportunity-catalogs"
    );
  });
});

describe("GET /api/opportunities/items/:id/photo", () => {
  it("serve o recorte por rota autorizada e caminho privado deterministico", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({ ...item, photoStatus: "confirmed", photoUrl: "/api/opportunities/items/item-1/photo" });

    const response = await getPhoto(new Request("http://localhost"), ctx(item.id));

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(downloadPrivateObject).toHaveBeenCalledWith(
      "opportunity-catalogs",
      "opportunities/project-1/batch-1/items/item-1.png"
    );
  });

  it("nao le crop nao confirmado ou fora do projeto", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce(null);

    const response = await getPhoto(new Request("http://localhost"), ctx("other"));

    expect(response.status).toBe(404);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it("falha sem expor detalhe quando o download privado do crop falha", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({ ...item, photoStatus: "confirmed" });
    downloadPrivateObject.mockRejectedValueOnce(new Error("service-secret: detalhe interno"));

    const response = await getPhoto(new Request("http://localhost"), ctx(item.id));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, error: "Falha ao carregar o recorte." });
  });
});
