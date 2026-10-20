import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  productFind: vi.fn(),
  productUpdate: vi.fn(),
  generationCreate: vi.fn(),
  generationUpdate: vi.fn(),
  webhookCreate: vi.fn(),
  buildPrompt: vi.fn(),
  generateCopy: vi.fn(),
  observePhotos: vi.fn(),
  resolvePhotos: vi.fn(),
  titlePatterns: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUniqueOrThrow: mocks.productFind, update: mocks.productUpdate, findMany: vi.fn() },
    aiGeneration: { create: mocks.generationCreate, update: mocks.generationUpdate },
    webhookLog: { create: mocks.webhookCreate }
  }
}));
vi.mock("@/lib/ai-copy", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ai-copy")>(),
  buildProductCopyPrompt: mocks.buildPrompt,
  generateCopyWithAi: mocks.generateCopy,
  observeProductPhotos: mocks.observePhotos
}));
vi.mock("@/lib/candidate-media", () => ({ resolveCopyPhotoUrls: mocks.resolvePhotos }));
vi.mock("@/lib/title-pattern-reference", () => ({ findTitlePatternExamples: mocks.titlePatterns }));

import { POST } from "@/app/api/n8n/products/[id]/generate-ai/route";

describe("geração de texto do produto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "development");
    mocks.productFind.mockResolvedValue({
      id: "product-1", project: { name: "Yan Química" }, projectId: "project-1", originalName: "Produto",
      relationType: "simple", sku: null, decisions: [], candidates: [], webhookLogs: [], aiGenerations: []
    });
    mocks.resolvePhotos.mockReturnValue([]);
    mocks.titlePatterns.mockResolvedValue([]);
    mocks.buildPrompt.mockReturnValue("prompt de teste");
    mocks.generateCopy.mockResolvedValue({ titleSeo: "Título", descriptionHtml: "<p>Promete resultado absoluto.</p>", rawResponse: "{}" });
    mocks.webhookCreate.mockResolvedValue({});
    mocks.generationCreate.mockResolvedValue({ id: "g1" });
    mocks.generationUpdate.mockImplementation(async ({ data }) => ({ id: "g1", ...data }));
    mocks.productUpdate.mockResolvedValue({});
  });

  it("recusa o antigo pedido de prévia sem gerar ou salvar texto por engano", async () => {
    const response = await POST(
      new Request("http://localhost/api/products/product-1/generate-ai", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ previewOnly: true, scope: "description" })
      }),
      { params: Promise.resolve({ id: "product-1" }) }
    );
    const body = await response.json();

    expect(response.status).toBe(410);
    expect(body.ok).toBe(false);
    expect(mocks.generateCopy).not.toHaveBeenCalled();
    expect(mocks.generationCreate).not.toHaveBeenCalled();
    expect(mocks.generationUpdate).not.toHaveBeenCalled();
    expect(mocks.productUpdate).not.toHaveBeenCalled();
    expect(mocks.webhookCreate).not.toHaveBeenCalled();
  });

  it("Yan Química usa a geração normal no local e salva título e descrição", async () => {
    const response = await POST(new Request("http://localhost/api/products/product-1/generate-ai", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}"
    }), { params: Promise.resolve({ id: "product-1" }) });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, status: "ai_generated", titleSeo: "Título", descriptionHtml: "<p>Promete resultado absoluto.</p>" });
    expect(body).not.toHaveProperty("descriptionReview");
    expect(body).not.toHaveProperty("previewOnly");
    expect(mocks.generationUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ titleSeo: "Título", descriptionHtml: "<p>Promete resultado absoluto.</p>", status: "ai_generated" }) }));
  });

  it("ajuste só de título mantém a identificação da descrição final manual", async () => {
    mocks.productFind.mockResolvedValue({
      id: "product-1", project: { name: "Projeto" }, projectId: "project-1", originalName: "Produto",
      relationType: "simple", sku: null, decisions: [], candidates: [], webhookLogs: [],
      aiGenerations: [{ promptUsed: "DESCRICAO_FINAL_MANUAL\nPrompt de título" }]
    });
    mocks.webhookCreate.mockResolvedValue({});
    mocks.generationCreate.mockResolvedValue({ id: "g1" });
    mocks.generationUpdate.mockImplementation(async ({ data }) => ({ id: "g1", ...data }));
    mocks.productUpdate.mockResolvedValue({});
    const response = await POST(new Request("http://localhost/api/products/product-1/generate-ai", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scope: "title", currentDescriptionHtml: "<p>Texto final</p>" })
    }), { params: Promise.resolve({ id: "product-1" }) });
    expect(response.status).toBe(200);
    expect((await response.json()).descriptionHtml).toBe("<p>Texto final</p>");
    expect(mocks.generationCreate.mock.calls[0][0].data.promptUsed).toMatch(/^DESCRICAO_FINAL_MANUAL\n/);
  });
});
