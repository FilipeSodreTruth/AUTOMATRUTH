import { beforeEach, describe, expect, it, vi } from "vitest";

const { sourcingBatchCreate, transaction, uploadObject, deleteImage } = vi.hoisted(() => {
  const sourcingBatchCreate = vi.fn();
  const transaction = vi.fn(async (operation: (client: unknown) => Promise<unknown>) =>
    operation({ sourcingBatch: { create: sourcingBatchCreate } })
  );
  return {
    sourcingBatchCreate,
    transaction,
    uploadObject: vi.fn(),
    deleteImage: vi.fn()
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: transaction } }));
vi.mock("@/lib/supabase-storage", () => ({ uploadObject, deleteImage }));

import { POST } from "@/app/api/opportunities/studies/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const PDF_MAX_BYTES = 52_428_800;

const catalogText = [
  "Codigo,Nome,Marca,Segmento,Tipo,Tecido / Linha,Tamanhos,Cores,Referencia da Foto,Pagina do PDF,Observacoes",
  ...Array.from({ length: 36 }, (_, index) => {
    const number = index + 1;
    const brand = ["Marca A", "Marca B", "Marca C"][index % 3];
    const segment = ["Adulto", "Plus Size", "Masculino"][Math.floor(index / 3) % 3];
    const type = ["Camiseta", "Calca", "Regata", "Short"][index % 4];
    return `COD-${String(number).padStart(3, "0")},Produto ${number},${brand},${segment},${type},Malha,P|M,Preto,${number}.jpg,${number},Nota ${number}`;
  })
].join("\n");

type RequestOptions = {
  targetCount?: string | number | null;
  seed?: string | null;
  name?: string | null;
  csv?: Blob | string | null;
  pdf?: Blob | string | null;
};

function requestWithCatalog(options: RequestOptions = {}) {
  const form = new FormData();
  const csv = options.csv === undefined ? new Blob([catalogText], { type: "text/csv" }) : options.csv;
  const pdf = options.pdf === undefined ? new Blob(["%PDF-1.7\nsource"], { type: "application/pdf" }) : options.pdf;
  const targetCount = options.targetCount === undefined ? 30 : options.targetCount;
  const seed = options.seed === undefined ? "seed-1" : options.seed;
  const name = options.name === undefined ? "Piloto Verao" : options.name;

  if (csv instanceof Blob) form.append("csv", csv, "catalogo.csv");
  else if (csv !== null) form.append("csv", csv);
  if (pdf instanceof Blob) form.append("pdf", pdf, "catalogo.pdf");
  else if (pdf !== null) form.append("pdf", pdf);
  if (targetCount !== null) form.append("targetCount", String(targetCount));
  if (seed !== null) form.append("seed", seed);
  if (name !== null) form.append("name", name);

  return new Request("http://localhost/api/opportunities/studies", { method: "POST", body: form });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isAdmin).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  sourcingBatchCreate.mockReset();
  transaction.mockClear();
  uploadObject.mockReset();
  deleteImage.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  uploadObject.mockResolvedValue({ path: "ignored", publicUrl: "https://storage.example/source.pdf" });
  sourcingBatchCreate.mockImplementation(async ({ data }: { data: { id: string } }) => ({ id: data.id }));
});

describe("POST /api/opportunities/studies", () => {
  it("recusa requisicao sem sessao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(requestWithCatalog());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "Nao autenticado." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("recusa operador", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(operator as never);

    const response = await POST(requestWithCatalog());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: "Apenas administradores podem criar estudos." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("exige projeto atual", async () => {
    vi.mocked(getCurrentProject).mockResolvedValue(null);

    const response = await POST(requestWithCatalog());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "Selecione um projeto." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["CSV ausente", { csv: null }],
    ["CSV que nao e arquivo", { csv: "conteudo" }],
    ["PDF ausente", { pdf: null }],
    ["PDF que nao e arquivo", { pdf: "conteudo" }],
    ["targetCount ausente", { targetCount: null }],
    ["targetCount malformado", { targetCount: "trinta" }],
    ["targetCount diferente de 30", { targetCount: 29 }]
  ] satisfies Array<[string, RequestOptions]>)("retorna 400 para multipart invalido: %s", async (_label, options) => {
    const response = await POST(requestWithCatalog(options));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: expect.any(String) });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("recusa PDF com content type diferente de application/pdf", async () => {
    const response = await POST(requestWithCatalog({
      pdf: new Blob(["nao e pdf"], { type: "text/plain" })
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "O arquivo PDF deve usar application/pdf." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("recusa PDF vazio", async () => {
    const response = await POST(requestWithCatalog({
      pdf: new Blob([], { type: "application/pdf" })
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "O arquivo PDF esta vazio." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("recusa arquivo application/pdf sem cabecalho PDF", async () => {
    const response = await POST(requestWithCatalog({
      pdf: new Blob(["nao e um PDF"], { type: "application/pdf" })
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "O arquivo enviado nao possui cabecalho PDF valido." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("aceita PDF com exatamente 52.428.800 bytes", async () => {
    const padding = new Uint8Array(PDF_MAX_BYTES - 5);
    const response = await POST(requestWithCatalog({
      pdf: new Blob(["%PDF-", padding], { type: "application/pdf" })
    }));

    expect(response.status).toBe(201);
    expect(uploadObject).toHaveBeenCalledWith(
      expect.stringMatching(/^opportunities\/project-1\/.+\/source\.pdf$/),
      expect.objectContaining({ byteLength: PDF_MAX_BYTES }),
      "application/pdf"
    );
  });

  it("recusa PDF acima do limite", async () => {
    const padding = new Uint8Array(PDF_MAX_BYTES - 4);
    const response = await POST(requestWithCatalog({
      pdf: new Blob(["%PDF-", padding], { type: "application/pdf" })
    }));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, error: "O arquivo PDF excede o limite de 50 MiB." });
    expect(uploadObject).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("cria exatamente 30 itens sem score e persiste hash, seed e manifesto ordenado", async () => {
    const response = await POST(requestWithCatalog());
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toMatchObject({ ok: true, batchId: expect.any(String), selectedCodes: expect.any(Array) });
    expect(body.selectedCodes).toHaveLength(30);
    expect(new Set(body.selectedCodes)).toHaveLength(30);

    expect(uploadObject).toHaveBeenCalledTimes(1);
    const [storagePath, pdfBytes, contentType] = uploadObject.mock.calls[0];
    expect(storagePath).toBe(`opportunities/project-1/${body.batchId}/source.pdf`);
    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    expect(contentType).toBe("application/pdf");

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(sourcingBatchCreate).toHaveBeenCalledTimes(1);
    const createInput = sourcingBatchCreate.mock.calls[0][0];
    expect(createInput).toMatchObject({
      data: {
        id: body.batchId,
        projectId: "project-1",
        userId: "admin-1",
        name: "Piloto Verao",
        status: "draft",
        marketplace: "mercado_livre",
        studyType: "catalog_opportunity",
        targetCount: 30,
        sampleSeed: "seed-1",
        sampleStrategy: "stratified_brand_segment_v1",
        sourceFileName: "catalogo.pdf",
        sourceHash: "b3eb72804e15d22b7d2f2c9ec11627a534fa58210aa116306fafb035fde5ee84",
        sourcePdfUrl: "https://storage.example/source.pdf"
      }
    });
    expect(createInput.data.items.create).toHaveLength(30);
    expect(createInput.data.items.create).toEqual(expect.arrayContaining([
      expect.objectContaining({
        inputName: expect.any(String),
        sourceCode: expect.any(String),
        score: null,
        rawRow: expect.any(String)
      })
    ]));
    expect(createInput.data.items.create.every((item: { score: unknown }) => item.score === null)).toBe(true);

    const manifest = JSON.parse(createInput.data.sampleManifest);
    expect(manifest).toHaveLength(30);
    expect(manifest.map((entry: { sampleOrder: number }) => entry.sampleOrder)).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 1)
    );
    expect(manifest.map((entry: { sourceCode: string }) => entry.sourceCode)).toEqual(body.selectedCodes);
    expect(manifest[0]).toEqual({
      sourceCode: body.selectedCodes[0],
      sampleOrder: 1,
      stratum: expect.any(String),
      sampleReason: expect.any(String)
    });
  });

  it("repete a mesma ordem do manifesto para o mesmo CSV e seed", async () => {
    const first = await POST(requestWithCatalog({ seed: "repeatable-seed" }));
    const firstBody = await first.json();
    const firstManifest = JSON.parse(sourcingBatchCreate.mock.calls[0][0].data.sampleManifest);

    sourcingBatchCreate.mockClear();
    const second = await POST(requestWithCatalog({ seed: "repeatable-seed" }));
    const secondBody = await second.json();
    const secondManifest = JSON.parse(sourcingBatchCreate.mock.calls[0][0].data.sampleManifest);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(secondBody.batchId).not.toBe(firstBody.batchId);
    expect(secondBody.selectedCodes).toEqual(firstBody.selectedCodes);
    expect(secondManifest).toEqual(firstManifest);
  });

  it("nao cria estudo quando o upload falha", async () => {
    uploadObject.mockRejectedValueOnce(new Error("Storage indisponivel"));

    const response = await POST(requestWithCatalog());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, error: "Falha ao armazenar o PDF de origem." });
    expect(transaction).not.toHaveBeenCalled();
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("limpa o PDF em best-effort quando a transacao falha sem deixar estudo parcial", async () => {
    transaction.mockRejectedValueOnce(new Error("database offline"));

    const response = await POST(requestWithCatalog());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: "Falha ao criar o estudo." });
    expect(uploadObject).toHaveBeenCalledTimes(1);
    expect(deleteImage).toHaveBeenCalledWith(uploadObject.mock.calls[0][0]);
    expect(sourcingBatchCreate).not.toHaveBeenCalled();
  });

  it("preserva a resposta da falha de banco quando a limpeza best-effort tambem falha", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    transaction.mockRejectedValueOnce(new Error("database offline"));
    deleteImage.mockRejectedValueOnce(new Error("cleanup offline"));

    try {
      const response = await POST(requestWithCatalog());

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ ok: false, error: "Falha ao criar o estudo." });
      expect(deleteImage).toHaveBeenCalledWith(uploadObject.mock.calls[0][0]);
    } finally {
      consoleError.mockRestore();
    }
  });
});
