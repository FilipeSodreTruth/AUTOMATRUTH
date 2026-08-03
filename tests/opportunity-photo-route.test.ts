import { randomBytes } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const {
  sourcingBatchFindFirst,
  sourcingBatchTxFindFirst,
  sourcingItemFindFirst,
  sourcingItemUpdate,
  sourcingItemUpdateMany,
  sourcingItemFindUnique,
  sourcingEvidenceFindFirst,
  sourcingEvidenceFindUnique,
  sourcingEvidenceUpsert,
  sourcingEvidenceUpdateMany,
  sourcingResearchQueryDeleteMany,
  sourcingComparableUpdateMany,
  transaction,
  downloadPrivateObject,
  streamPrivateObject,
  createPrivateObjectIfAbsent,
  deleteObject,
  getPrivatePdfPageSize
} = vi.hoisted(() => {
  const sourcingBatchFindFirst = vi.fn();
  const sourcingBatchTxFindFirst = vi.fn();
  const sourcingItemFindFirst = vi.fn();
  const sourcingItemUpdate = vi.fn();
  const sourcingItemUpdateMany = vi.fn();
  const sourcingItemFindUnique = vi.fn();
  const sourcingEvidenceFindFirst = vi.fn();
  const sourcingEvidenceFindUnique = vi.fn();
  const sourcingEvidenceUpsert = vi.fn();
  const sourcingEvidenceUpdateMany = vi.fn();
  const sourcingResearchQueryDeleteMany = vi.fn();
  const sourcingComparableUpdateMany = vi.fn();
  const transaction = vi.fn(async (operation: (client: unknown) => Promise<unknown>) =>
    operation({
      sourcingItem: {
        update: sourcingItemUpdate,
        updateMany: sourcingItemUpdateMany,
        findUnique: sourcingItemFindUnique
      },
      sourcingBatch: { findFirst: sourcingBatchTxFindFirst },
      sourcingEvidence: { findUnique: sourcingEvidenceFindUnique, upsert: sourcingEvidenceUpsert, updateMany: sourcingEvidenceUpdateMany },
      sourcingResearchQuery: { deleteMany: sourcingResearchQueryDeleteMany },
      sourcingComparable: { updateMany: sourcingComparableUpdateMany }
    })
  );
  return {
    sourcingBatchFindFirst,
    sourcingBatchTxFindFirst,
    sourcingItemFindFirst,
    sourcingItemUpdate,
    sourcingItemUpdateMany,
    sourcingItemFindUnique,
    sourcingEvidenceFindFirst,
    sourcingEvidenceFindUnique,
    sourcingEvidenceUpsert,
    sourcingEvidenceUpdateMany,
    sourcingResearchQueryDeleteMany,
    sourcingComparableUpdateMany,
    transaction,
    downloadPrivateObject: vi.fn(),
    streamPrivateObject: vi.fn(),
    createPrivateObjectIfAbsent: vi.fn(),
    deleteObject: vi.fn(),
    getPrivatePdfPageSize: vi.fn()
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingBatch: { findFirst: sourcingBatchFindFirst },
    sourcingItem: { findFirst: sourcingItemFindFirst },
    sourcingEvidence: { findFirst: sourcingEvidenceFindFirst, findUnique: sourcingEvidenceFindUnique },
    $transaction: transaction
  }
}));
vi.mock("@/lib/supabase-storage", () => ({
  OPPORTUNITY_STORAGE_BUCKET: "opportunity-catalogs",
  downloadPrivateObject,
  streamPrivateObject,
  uploadPrivateObject: createPrivateObjectIfAbsent,
  createPrivateObjectIfAbsent,
  deleteObject
}));
vi.mock("@/lib/opportunities/pdf-page", () => ({ getPrivatePdfPageSize }));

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
  sourceFileName: "catalogo\r\nX-Evil: yes.csv",
  status: "review"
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
let pngBytes: Uint8Array;
let secondPngBytes: Uint8Array;
let onePixelPngBytes: Uint8Array;
let largeCompressedJpeg: Uint8Array;

beforeAll(async () => {
  pngBytes = new Uint8Array(await sharp({
    create: { width: 120, height: 80, channels: 4, background: { r: 30, g: 80, b: 140, alpha: 1 } }
  }).png().toBuffer());
  secondPngBytes = new Uint8Array(await sharp({
    create: { width: 120, height: 80, channels: 4, background: { r: 180, g: 40, b: 60, alpha: 1 } }
  }).png().toBuffer());
  onePixelPngBytes = new Uint8Array(await sharp({
    create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } }
  }).png().toBuffer());
  largeCompressedJpeg = new Uint8Array(await sharp(randomBytes(2_100 * 2_100 * 3), {
    raw: { width: 2_100, height: 2_100, channels: 3 }
  }).jpeg({ quality: 90 }).toBuffer());
});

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
  pageWidth?: string;
  pageHeight?: string;
  renderScale?: string;
  extra?: FormDataEntryValue;
  contentLength?: string;
};

function photoRequest(options: PhotoRequestOptions = {}) {
  const form = new FormData();
  const confirm = options.confirm === undefined ? "true" : options.confirm;
  const image = options.image === undefined ? new Blob([blobPart(pngBytes)], { type: "image/png" }) : options.image;
  if (confirm !== null) form.append("confirm", confirm);
  if (image instanceof Blob) form.append("image", image, image.type === "image/jpeg" ? "recorte.jpg" : "recorte.png");
  else if (image !== null) form.append("image", image);
  form.append("page", options.page ?? "3");
  form.append("x", options.x ?? "10");
  form.append("y", options.y ?? "20");
  form.append("width", options.width ?? "120");
  form.append("height", options.height ?? "80");
  form.append("pageWidth", options.pageWidth ?? "600");
  form.append("pageHeight", options.pageHeight ?? "450");
  form.append("renderScale", options.renderScale ?? "1.5");
  if (options.extra !== undefined) form.append("extra", options.extra);
  return new Request("http://localhost/api/opportunities/items/item-1/photo", {
    method: "POST",
    body: form,
    headers: options.contentLength ? { "content-length": options.contentLength } : undefined
  });
}

function blobPart(bytes: Uint8Array): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}

function privateStream(bytes: Uint8Array, contentType: string) {
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      }
    }),
    contentType,
    contentLength: bytes.byteLength
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  sourcingBatchFindFirst.mockResolvedValue(batch);
  sourcingBatchTxFindFirst.mockResolvedValue({ id: batch.id, status: "review" });
  sourcingItemFindFirst.mockResolvedValue(item);
  sourcingEvidenceFindFirst.mockResolvedValue({ id: "evidence-1", contentHash: "a".repeat(64) });
  sourcingEvidenceFindUnique.mockResolvedValue(null);
  sourcingItemUpdateMany.mockResolvedValue({ count: 1 });
  sourcingItemFindUnique.mockResolvedValue({
    id: item.id,
    batchId: item.batchId,
    currentPhotoEvidenceHash: null
  });
  downloadPrivateObject.mockResolvedValue({ bytes: pngBytes, contentType: "image/png" });
  streamPrivateObject.mockImplementation(async () => privateStream(pngBytes, "image/png"));
  createPrivateObjectIfAbsent.mockImplementation(async (_bucket: string, path: string) => ({ path, created: true }));
  sourcingItemUpdate.mockResolvedValue({ ...item, photoStatus: "confirmed", researchLeaseGeneration: 1 });
  sourcingEvidenceUpsert.mockResolvedValue({ id: "evidence-1" });
  sourcingEvidenceUpdateMany.mockResolvedValue({ count: 4 });
  sourcingResearchQueryDeleteMany.mockResolvedValue({ count: 3 });
  sourcingComparableUpdateMany.mockResolvedValue({ count: 12 });
  getPrivatePdfPageSize.mockResolvedValue({ width: 400, height: 300 });
});

describe("GET /api/opportunities/studies/:id/source-pdf", () => {
  it("exige sessao de administrador e projeto atual", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await getSourcePdf(new Request("http://localhost"), ctx(batch.id))).status).toBe(400);
    expect(streamPrivateObject).not.toHaveBeenCalled();
  });

  it("nao le PDF de estudo fora do projeto ou de outro tipo", async () => {
    sourcingBatchFindFirst.mockResolvedValueOnce(null);

    const response = await getSourcePdf(new Request("http://localhost"), ctx("other"));

    expect(response.status).toBe(404);
    expect(streamPrivateObject).not.toHaveBeenCalled();
  });

  it("encaminha o stream privado do PDF sem buffer, com headers endurecidos", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const upstream = privateStream(pdfBytes, "application/octet-stream");
    streamPrivateObject.mockResolvedValueOnce(upstream);

    const response = await getSourcePdf(new Request("http://localhost"), ctx(batch.id));

    expect(response.status).toBe(200);
    expect(response.body).toBe(upstream.body);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pdfBytes);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="[^"\r\n]+\.pdf"$/);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(streamPrivateObject).toHaveBeenCalledWith("opportunity-catalogs", batch.sourcePdfUrl);
  });

  it("falha com seguranca quando o objeto privado nao pode ser lido", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    streamPrivateObject.mockRejectedValueOnce(new Error("service-secret: storage offline"));

    try {
      const response = await getSourcePdf(new Request("http://localhost"), ctx(batch.id));

      expect(response.status).toBe(502);
      const body = await response.json();
      expect(body).toEqual({ ok: false, error: "Falha ao carregar o PDF de origem." });
      expect(JSON.stringify(body)).not.toContain("service-secret");
      expect(consoleError).toHaveBeenCalledWith(
        "Falha tecnica ao carregar PDF privado do estudo.",
        expect.objectContaining({ message: "service-secret: storage offline" })
      );
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe("POST /api/opportunities/items/:id/photo", () => {
  it("revalida completed dentro da tx quando o status muda após a leitura externa e compensa upload novo", async () => {
    sourcingBatchTxFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(409);
    expect(sourcingItemUpdate).not.toHaveBeenCalled();
    expect(sourcingEvidenceUpsert).not.toHaveBeenCalled();
    expect(deleteObject).toHaveBeenCalledWith(
      expect.stringMatching(/^opportunities\/project-1\/batch-1\/items\/item-1\/evidence\/[a-f0-9]{64}\.png$/),
      "opportunity-catalogs"
    );
  });

  it("nunca remove objeto hash-addressed preexistente quando perde o fence", async () => {
    createPrivateObjectIfAbsent.mockResolvedValueOnce({ path: "immutable.png", created: false });
    sourcingBatchTxFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(409);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("não remove objeto criado por esta chamada quando concorrente já adotou o mesmo hash", async () => {
    createPrivateObjectIfAbsent.mockResolvedValueOnce({ path: "immutable.png", created: true });
    sourcingBatchTxFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });
    sourcingEvidenceFindUnique.mockResolvedValueOnce({ id: "concurrent-evidence" });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(409);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("recusa completed no preflight antes de ler PDF ou escrever storage", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...batch, status: "completed" } });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(409);
    expect(getPrivatePdfPageSize).not.toHaveBeenCalled();
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it("nao confirma foto de item fora do projeto", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce(null);

    const response = await confirmPhoto(photoRequest(), ctx("other"));

    expect(response.status).toBe(404);
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("exige confirm=true antes de armazenar o recorte", async () => {
    const response = await confirmPhoto(photoRequest({ confirm: "false" }), ctx(item.id));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "Confirme explicitamente o recorte." });
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejeita Content-Length excessivo antes de materializar multipart", async () => {
    const request = photoRequest({ contentLength: String(12_582_912 + 65_537) });
    const formData = vi.spyOn(request, "formData");

    const response = await confirmPhoto(request, ctx(item.id));

    expect(response.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
  });

  it("interrompe multipart chunked acima do limite antes de materializa-lo", async () => {
    const chunk = new Uint8Array(7_000_000);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 2) return controller.close();
        sent += 1;
        controller.enqueue(chunk);
      }
    });
    const request = new Request("http://localhost/api/opportunities/items/item-1/photo", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=bounded-test" },
      body,
      duplex: "half"
    } as RequestInit & { duplex: "half" });

    const response = await confirmPhoto(request, ctx(item.id));

    expect(response.status).toBe(413);
    expect(sent).toBe(2);
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
  });

  it("rejeita campos multipart inesperados em vez de ignora-los", async () => {
    const response = await confirmPhoto(photoRequest({ extra: "conteudo inesperado" }), ctx(item.id));

    expect(response.status).toBe(400);
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
  });

  it.each([
    ["campo ausente", { image: null }, 400],
    ["campo textual", { image: "nao-arquivo" }, 400],
    ["MIME nao permitido", { image: new Blob(["nao-webp"], { type: "image/webp" }) }, 400],
    ["arquivo vazio", { image: new Blob([], { type: "image/png" }) }, 400],
    ["PNG sem magic bytes", { image: new Blob(["nao-png"], { type: "image/png" }) }, 400],
    ["PNG truncado", { image: new Blob([blobPart(truncatedPngBytes)], { type: "image/png" }) }, 400],
    ["JPEG sem magic bytes", { image: new Blob(["nao-jpeg"], { type: "image/jpeg" }) }, 400],
    [
      "acima de 12 MiB",
      { image: new Blob([blobPart(new Uint8Array(12_582_913))], { type: "image/png" }) },
      413
    ]
  ] satisfies Array<[string, PhotoRequestOptions, number]>)("rejeita imagem invalida: %s", async (_label, options, status) => {
    const response = await confirmPhoto(photoRequest(options), ctx(item.id));

    expect(response.status).toBe(status);
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["pagina diferente", { page: "2" }],
    ["pagina fracionaria", { page: "3.5" }],
    ["y negativo", { y: "-1" }],
    ["largura infinita", { width: "Infinity" }],
    ["altura vazia", { height: "" }],
    ["largura da pagina divergente", { pageWidth: "602" }],
    ["altura da pagina divergente", { pageHeight: "452" }],
    ["escala divergente das dimensoes", { renderScale: "2" }],
    ["recorte ultrapassa a direita", { x: "500", width: "120" }],
    ["recorte ultrapassa a base", { y: "400", height: "80" }]
  ] satisfies Array<[string, PhotoRequestOptions]>)("rejeita metadado de recorte invalido: %s", async (_label, options) => {
    const response = await confirmPhoto(photoRequest(options), ctx(item.id));

    expect(response.status).toBe(400);
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("aceita recorte cuja origem x/y e zero", async () => {
    const response = await confirmPhoto(photoRequest({ x: "0", y: "0" }), ctx(item.id));

    expect(response.status).toBe(200);
  });

  it("rejeita quando dimensoes decodificadas nao correspondem ao retangulo", async () => {
    const response = await confirmPhoto(photoRequest({
      image: new Blob([blobPart(onePixelPngBytes)], { type: "image/png" })
    }), ctx(item.id));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "As dimensoes da imagem nao correspondem ao recorte." });
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
  });

  it("rejeita PNG normalizado acima de 12 MiB mesmo com entrada menor", async () => {
    expect(largeCompressedJpeg.byteLength).toBeLessThan(12_582_912);
    getPrivatePdfPageSize.mockResolvedValueOnce({ width: 1_400, height: 1_400 });

    const response = await confirmPhoto(photoRequest({
      image: new Blob([blobPart(largeCompressedJpeg)], { type: "image/jpeg" }),
      x: "0",
      y: "0",
      width: "2100",
      height: "2100",
      pageWidth: "2100",
      pageHeight: "2100"
    }), ctx(item.id));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, error: "O recorte normalizado excede o limite de 12 MiB." });
    expect(createPrivateObjectIfAbsent).not.toHaveBeenCalled();
  });

  it("salva recorte privado e evidencia imutavel somente com confirm=true", async () => {
    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      photoUrl: "/api/opportunities/items/item-1/photo",
      photoStatus: "confirmed"
    });
    const evidence = sourcingEvidenceUpsert.mock.calls[0][0];
    const contentHash = evidence.where.batchId_evidenceKey_contentHash.contentHash;
    expect(sourcingItemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: item.batchId, currentPhotoEvidenceHash: null },
      data: expect.objectContaining({
        photoUrl: "/api/opportunities/items/item-1/photo",
        photoStatus: "confirmed",
        currentPhotoEvidenceHash: contentHash,
        researchLeaseGeneration: { increment: 1 },
        researchLeaseStartedAt: null,
        researchPrerequisiteHash: null,
        researchStatus: "pending",
        researchError: null,
        profileJson: null,
        categoryId: null,
        categoryStatus: null
      })
    });
    const immutableStoragePath = `opportunities/project-1/batch-1/items/item-1/evidence/${contentHash}.png`;
    expect(createPrivateObjectIfAbsent).toHaveBeenNthCalledWith(
      1,
      "opportunity-catalogs",
      immutableStoragePath,
      expect.any(Uint8Array),
      "image/png"
    );
    expect(createPrivateObjectIfAbsent).toHaveBeenCalledTimes(1);
    expect(evidence.where.batchId_evidenceKey_contentHash).toEqual({
      batchId: batch.id,
      evidenceKey: "catalog-photo:item-1",
      contentHash
    });
    expect(evidence.update).toEqual({});
    expect(evidence.create).toMatchObject({
      batchId: batch.id,
      itemId: item.id,
      source: "catalog",
      evidenceKey: "catalog-photo:item-1",
      visualUrl: `/api/opportunities/items/item-1/photo?evidence=${contentHash}`,
      contentHash,
      capturedAt: expect.any(Date)
    });
    expect(JSON.parse(evidence.create.rawPayload)).toEqual({
      crop: {
        page: 3,
        x: 10,
        y: 20,
        width: 120,
        height: 80,
        pageWidth: 600,
        pageHeight: 450,
        renderScale: 1.5
      },
      decodedImage: { width: 120, height: 80 },
      immutableStoragePath,
      photoUrl: "/api/opportunities/items/item-1/photo",
      contentType: "image/png"
    });
    expect(createPrivateObjectIfAbsent.mock.invocationCallOrder[0]).toBeLessThan(transaction.mock.invocationCallOrder[0]);
  });

  it("retry do mesmo recorte nao invalida a geracao de pesquisa", async () => {
    await confirmPhoto(photoRequest(), ctx(item.id));
    const contentHash = sourcingEvidenceUpsert.mock.calls[0][0].create.contentHash;
    sourcingItemUpdate.mockClear();
    sourcingItemFindUnique.mockResolvedValueOnce({
      id: item.id, batchId: item.batchId, currentPhotoEvidenceHash: contentHash
    });
    sourcingEvidenceFindUnique.mockResolvedValue({ id: "same-photo" });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(200);
    expect(sourcingItemUpdate).not.toHaveBeenCalled();
  });

  it("reativar recorte historico troca o ponteiro e invalida a pesquisa", async () => {
    await confirmPhoto(photoRequest(), ctx(item.id));
    const historicalHash = sourcingEvidenceUpsert.mock.calls[0][0].create.contentHash;
    sourcingItemUpdate.mockClear();
    sourcingEvidenceUpsert.mockClear();
    sourcingItemFindUnique.mockResolvedValueOnce({
      id: item.id, batchId: item.batchId, currentPhotoEvidenceHash: "d".repeat(64)
    });
    sourcingEvidenceFindUnique.mockResolvedValue({ id: "historical-photo" });

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(200);
    expect(sourcingItemUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        currentPhotoEvidenceHash: historicalHash,
        researchLeaseGeneration: { increment: 1 },
        researchPrerequisiteHash: null
      })
    }));
    expect(sourcingEvidenceUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        source: "catalog_activation",
        evidenceKey: `catalog-photo-activation:${item.id}`
      })
    }));
  });

  it("substituir recorte invalida perfil, categoria, pesquisa e decisões sem apagar comparáveis", async () => {
    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(200);
    expect(sourcingItemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: item.batchId, currentPhotoEvidenceHash: null },
      data: expect.objectContaining({
        photoStatus: "confirmed",
        currentPhotoEvidenceHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        profileJson: null,
        categoryId: null,
        categoryStatus: null,
        analysis: null,
        demandLevel: null,
        competitionLevel: null,
        priceEvidenceJson: null,
        evidenceConfidence: null,
        conclusion: null,
        conclusionReasons: null,
        score: null,
        researchLeaseGeneration: { increment: 1 }
      })
    });
    expect(sourcingResearchQueryDeleteMany).toHaveBeenCalledWith({ where: { itemId: item.id } });
    expect(sourcingComparableUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { itemId: item.id },
      data: expect.objectContaining({ included: null, reviewedAt: null })
    }));
  });

  it("repetir a mesma confirmacao reutiliza a chave unica da evidencia", async () => {
    await confirmPhoto(photoRequest(), ctx(item.id));
    const first = sourcingEvidenceUpsert.mock.calls.find((call) =>
      call[0].create.evidenceKey === `catalog-photo:${item.id}`
    )![0];
    sourcingItemFindUnique.mockResolvedValueOnce({
      id: item.id,
      batchId: item.batchId,
      currentPhotoEvidenceHash: first.create.contentHash
    });
    await confirmPhoto(photoRequest(), ctx(item.id));

    const catalogCalls = sourcingEvidenceUpsert.mock.calls.filter((call) =>
      call[0].create.evidenceKey === `catalog-photo:${item.id}`
    );
    expect(catalogCalls).toHaveLength(1);
  });

  it("nao persiste quando o upload privado falha", async () => {
    createPrivateObjectIfAbsent.mockRejectedValueOnce(new Error("storage offline"));

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(502);
    expect(transaction).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("falha de transacao preserva o alias atual e nunca remove versao duravel", async () => {
    transaction.mockRejectedValueOnce(new Error("database offline"));

    const response = await confirmPhoto(photoRequest(), ctx(item.id));

    expect(response.status).toBe(500);
    expect(createPrivateObjectIfAbsent).toHaveBeenCalledTimes(1);
    expect(createPrivateObjectIfAbsent.mock.calls[0][1]).toMatch(/\/evidence\/[a-f0-9]{64}\.png$/);
    expect(deleteObject).not.toHaveBeenCalled();
    expect(createPrivateObjectIfAbsent.mock.calls.some((call) => call[1] === "opportunities/project-1/batch-1/items/item-1.png"))
      .toBe(false);
  });

  it("confirmacao duravel nao depende de alias mutavel", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      const response = await confirmPhoto(photoRequest(), ctx(item.id));

      expect(response.status).toBe(200);
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(sourcingItemUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          researchLeaseGeneration: { increment: 1 },
          researchLeaseStartedAt: null,
          researchPrerequisiteHash: null,
          researchStatus: "pending",
          researchError: null
        })
      }));
      expect(createPrivateObjectIfAbsent).toHaveBeenCalledTimes(1);
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("confirmacoes concorrentes nunca apagam uma versao duravel", async () => {
    transaction
      .mockRejectedValueOnce(new Error("database offline"))
      .mockImplementationOnce(async (operation: (client: unknown) => Promise<unknown>) => operation({
        sourcingBatch: { findFirst: sourcingBatchTxFindFirst },
        sourcingItem: {
          update: sourcingItemUpdate,
          updateMany: sourcingItemUpdateMany,
          findUnique: sourcingItemFindUnique
        },
        sourcingEvidence: { findUnique: sourcingEvidenceFindUnique, upsert: sourcingEvidenceUpsert, updateMany: sourcingEvidenceUpdateMany },
        sourcingResearchQuery: { deleteMany: sourcingResearchQueryDeleteMany },
        sourcingComparable: { updateMany: sourcingComparableUpdateMany }
      }));

    const responses = await Promise.all([
      confirmPhoto(photoRequest(), ctx(item.id)),
      confirmPhoto(photoRequest({ image: new Blob([blobPart(secondPngBytes)], { type: "image/png" }) }), ctx(item.id))
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 500]);
    const immutablePaths = createPrivateObjectIfAbsent.mock.calls
      .map((call) => String(call[1]))
      .filter((path) => path.includes("/evidence/"));
    expect(new Set(immutablePaths).size).toBe(2);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("duas primeiras confirmacoes identicas invalidam a geracao exatamente uma vez", async () => {
    let currentPhotoEvidenceHash: string | null = null;
    let researchLeaseGeneration = 0;
    let transactionTail = Promise.resolve();
    transaction.mockImplementation(async (operation: (client: unknown) => Promise<unknown>) => {
      const previous = transactionTail;
      let release!: () => void;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await operation({
          sourcingBatch: { findFirst: sourcingBatchTxFindFirst },
          sourcingItem: {
            updateMany: vi.fn(async (args) => {
              await sourcingItemUpdateMany(args);
              if (args.where.currentPhotoEvidenceHash !== currentPhotoEvidenceHash) return { count: 0 };
              currentPhotoEvidenceHash = args.data.currentPhotoEvidenceHash;
              if (args.data.researchLeaseGeneration?.increment === 1) researchLeaseGeneration += 1;
              return { count: 1 };
            }),
            findUnique: vi.fn(async () => ({
              id: item.id, batchId: item.batchId, currentPhotoEvidenceHash, researchLeaseGeneration
            }))
          },
          sourcingEvidence: {
            findUnique: sourcingEvidenceFindUnique,
            upsert: sourcingEvidenceUpsert,
            updateMany: sourcingEvidenceUpdateMany
          },
          sourcingResearchQuery: { deleteMany: sourcingResearchQueryDeleteMany },
          sourcingComparable: { updateMany: sourcingComparableUpdateMany }
        });
      } finally {
        release();
      }
    });

    const responses = await Promise.all([
      confirmPhoto(photoRequest(), ctx(item.id)),
      confirmPhoto(photoRequest(), ctx(item.id))
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(researchLeaseGeneration).toBe(1);
    expect(currentPhotoEvidenceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createPrivateObjectIfAbsent.mock.calls.filter((call) => String(call[1]).endsWith(`/items/${item.id}.png`)))
      .toHaveLength(0);
  });

  it("confirmacoes antiga e nova intercaladas mantem bytes da rota estavel alinhados ao ponteiro", async () => {
    let currentPhotoEvidenceHash: string | null = null;
    let researchLeaseGeneration = 0;
    let transactionTail = Promise.resolve();
    const stored = new Map<string, Uint8Array>();
    createPrivateObjectIfAbsent.mockImplementation(async (_bucket: string, path: string, bytes: Uint8Array) => {
      stored.set(path, new Uint8Array(bytes));
      return { path };
    });
    transaction.mockImplementation(async (operation: (client: unknown) => Promise<unknown>) => {
      const previous = transactionTail;
      let release!: () => void;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await operation({
          sourcingBatch: { findFirst: sourcingBatchTxFindFirst },
          sourcingItem: {
            updateMany: vi.fn(async (args) => {
              await sourcingItemUpdateMany(args);
              if (args.where.currentPhotoEvidenceHash !== currentPhotoEvidenceHash) return { count: 0 };
              currentPhotoEvidenceHash = args.data.currentPhotoEvidenceHash;
              if (args.data.researchLeaseGeneration?.increment === 1) researchLeaseGeneration += 1;
              return { count: 1 };
            }),
            findUnique: vi.fn(async () => ({
              id: item.id, batchId: item.batchId, currentPhotoEvidenceHash, researchLeaseGeneration
            }))
          },
          sourcingEvidence: { upsert: sourcingEvidenceUpsert, updateMany: sourcingEvidenceUpdateMany },
          sourcingResearchQuery: { deleteMany: sourcingResearchQueryDeleteMany },
          sourcingComparable: { updateMany: sourcingComparableUpdateMany }
        });
      } finally {
        release();
      }
    });

    await confirmPhoto(photoRequest(), ctx(item.id));
    await confirmPhoto(photoRequest({ image: new Blob([blobPart(secondPngBytes)], { type: "image/png" }) }), ctx(item.id));
    const catalogHashes = sourcingEvidenceUpsert.mock.calls
      .filter((call) => call[0].create.evidenceKey === `catalog-photo:${item.id}`)
      .map((call) => call[0].create.contentHash);
    expect(new Set(catalogHashes).size).toBe(2);

    const responses = await Promise.all([
      confirmPhoto(photoRequest(), ctx(item.id)),
      confirmPhoto(photoRequest({ image: new Blob([blobPart(secondPngBytes)], { type: "image/png" }) }), ctx(item.id))
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(currentPhotoEvidenceHash).toMatch(/^[a-f0-9]{64}$/);

    sourcingItemFindFirst.mockResolvedValueOnce({
      ...item, photoStatus: "confirmed", currentPhotoEvidenceHash
    });
    sourcingEvidenceFindFirst.mockImplementationOnce(async (args) => ({
      id: "active", contentHash: args.where.contentHash
    }));
    streamPrivateObject.mockImplementationOnce(async (_bucket: string, path: string) => {
      const bytes = stored.get(path);
      if (!bytes) throw new Error("active bytes missing");
      return privateStream(bytes, "image/png");
    });

    const stable = await getPhoto(new Request("http://localhost"), ctx(item.id));
    expect(stable.status).toBe(200);
    expect(new Uint8Array(await stable.arrayBuffer())).toEqual(stored.get(
      `opportunities/project-1/batch-1/items/item-1/evidence/${currentPhotoEvidenceHash}.png`
    ));
    expect(createPrivateObjectIfAbsent.mock.calls.some((call) => String(call[1]).endsWith(`/items/${item.id}.png`)))
      .toBe(false);
  });
});

describe("GET /api/opportunities/items/:id/photo", () => {
  it("serve pela rota estavel somente a evidencia apontada no item", async () => {
    const currentHash = "b".repeat(64);
    sourcingItemFindFirst.mockResolvedValueOnce({
      ...item,
      photoStatus: "confirmed",
      photoUrl: "/api/opportunities/items/item-1/photo",
      currentPhotoEvidenceHash: currentHash
    });
    sourcingEvidenceFindFirst.mockResolvedValueOnce({ id: "current", contentHash: currentHash });

    const response = await getPhoto(new Request("http://localhost"), ctx(item.id));

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(streamPrivateObject).toHaveBeenCalledWith(
      "opportunity-catalogs",
      `opportunities/project-1/batch-1/items/item-1/evidence/${currentHash}.png`
    );
    expect(sourcingEvidenceFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ contentHash: currentHash })
    }));
  });

  it("falha fechado quando o item confirmado ainda nao possui ponteiro de foto", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({
      ...item, photoStatus: "confirmed", currentPhotoEvidenceHash: null
    });

    const response = await getPhoto(new Request("http://localhost"), ctx(item.id));

    expect(response.status).toBe(409);
    expect(streamPrivateObject).not.toHaveBeenCalled();
  });

  it("preserva bytes historicos depois de uma reconfirmacao", async () => {
    const stored = new Map<string, Uint8Array>();
    createPrivateObjectIfAbsent.mockImplementation(async (_bucket: string, path: string, bytes: Uint8Array) => {
      stored.set(path, new Uint8Array(bytes));
      return { path };
    });

    await confirmPhoto(photoRequest(), ctx(item.id));
    await confirmPhoto(photoRequest({ image: new Blob([blobPart(secondPngBytes)], { type: "image/png" }) }), ctx(item.id));
    const firstHash = sourcingEvidenceUpsert.mock.calls[0][0].create.contentHash;
    const secondHash = sourcingEvidenceUpsert.mock.calls[1][0].create.contentHash;
    expect(firstHash).not.toBe(secondHash);
    sourcingItemFindFirst.mockResolvedValueOnce({ ...item, photoStatus: "confirmed" });
    sourcingEvidenceFindFirst.mockResolvedValueOnce({ id: "first", contentHash: firstHash });
    streamPrivateObject.mockImplementationOnce(async (_bucket: string, path: string) => {
      const bytes = stored.get(path);
      if (!bytes) throw new Error("missing immutable object");
      return privateStream(bytes, "image/png");
    });

    const response = await getPhoto(
      new Request(`http://localhost/api/opportunities/items/item-1/photo?evidence=${firstHash}`),
      ctx(item.id)
    );

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      stored.get(`opportunities/project-1/batch-1/items/item-1/evidence/${firstHash}.png`)
    );
    expect(sourcingEvidenceFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ contentHash: firstHash, itemId: item.id })
    }));
  });

  it("nao le crop nao confirmado ou fora do projeto", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce(null);

    const response = await getPhoto(new Request("http://localhost"), ctx("other"));

    expect(response.status).toBe(404);
    expect(streamPrivateObject).not.toHaveBeenCalled();
  });

  it("falha sem expor detalhe quando o download privado do crop falha", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({
      ...item, photoStatus: "confirmed", currentPhotoEvidenceHash: "a".repeat(64)
    });
    streamPrivateObject.mockRejectedValueOnce(new Error("service-secret: detalhe interno"));

    const response = await getPhoto(new Request("http://localhost"), ctx(item.id));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, error: "Falha ao carregar o recorte." });
  });
});
