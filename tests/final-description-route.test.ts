import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ find: vi.fn(), create: vi.fn(), update: vi.fn(), transaction: vi.fn(), source: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  productReview: { findUnique: db.find, update: db.update },
  aiGeneration: { create: db.create },
  webhookLog: { create: db.source },
  $transaction: db.transaction
} }));
vi.mock("@/lib/title-pattern-reference", () => ({ findTitlePatternExamples: vi.fn(async () => []) }));

import { POST } from "@/app/api/products/[id]/final-description/route";

const description = "Descrição pronta & revisada pelo cliente.\nMedida < 10 cm. Não reescrever!";

function request(value: unknown = description) {
  return POST(new Request("http://localhost/api/products/p1/final-description", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ description: value })
  }), { params: Promise.resolve({ id: "p1" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AI_API_KEY", "chave-de-teste");
  db.find.mockResolvedValue({ id: "p1", originalName: "Estojo Escolar Organizador de Lápis e Canetas para Escola", projectId: "project-1", rawSpreadsheetData: '{"Marca":"Teste","SKU":"SEGREDO-SKU","Custo":10}' });
  db.create.mockImplementation(async ({ data }) => ({ id: "g1", ...data }));
  db.update.mockResolvedValue({});
  db.transaction.mockImplementation(async (callback) => callback({ aiGeneration: { create: db.create }, productReview: { update: db.update } }));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"titulo_seo":"Estojo Escolar Organizador de Lápis e Canetas para Escola"}' } }] }))));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("descrição final manual", () => {
  it("salva o conteúdo literal e gera apenas título, sem criar fonte de referência", async () => {
    const response = await request();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, titleSeo: "Estojo Escolar Organizador de Lápis e Canetas para Escola", descriptionHtml: "<p>Descrição pronta &amp; revisada pelo cliente.<br>Medida &lt; 10 cm. Não reescrever!</p>" });
    expect(db.create).toHaveBeenCalledWith({ data: expect.objectContaining({ productReviewId: "p1", titleSeo: "Estojo Escolar Organizador de Lápis e Canetas para Escola", descriptionHtml: body.descriptionHtml, status: "ai_generated" }) });
    expect(db.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { status: "ai_generated" } });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.source).not.toHaveBeenCalled();
    const aiRequest = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    const prompt = aiRequest.messages[1].content;
    expect(prompt).toContain('{"titulo_seo":"..."}');
    expect(prompt).not.toContain('"descricao_html"');
    expect(prompt).not.toContain("SEGREDO-SKU");
    expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
  });

  it("ignora descrição devolvida pelo modelo e limita o título a 60 caracteres", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ titulo_seo: "Estojo Escolar Organizador de Lápis e Canetas para Escola resistente espaçoso colorido para material de desenho e escrita infantil", descricao_html: "<p>Conteúdo inventado</p>" }) } }] })));
    const body = await (await request()).json();
    expect(body.titleSeo.length).toBeLessThanOrEqual(60);
    expect(body.descriptionHtml).toBe("<p>Descrição pronta &amp; revisada pelo cliente.<br>Medida &lt; 10 cm. Não reescrever!</p>");
  });

  it.each(["", "curta", null, 123])("rejeita entrada inválida sem chamar IA ou gravar: %s", async (value) => {
    expect((await request(value)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("produto inexistente retorna 404", async () => {
    db.find.mockResolvedValue(null);
    expect((await request()).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falha da IA preserva geração e status anteriores", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("Provedor indisponível"));
    const response = await request();
    expect(response.status).toBe(500);
    expect((await response.json()).ok).toBe(false);
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.create).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});
