import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildClassificationPrompt, classifyProductsWithAi } from "@/lib/product-category-classifier";

describe("buildClassificationPrompt", () => {
  it("lista categorias existentes e produtos, e pede JSON no formato certo", () => {
    const prompt = buildClassificationPrompt(
      [{ id: "p1", name: "Luminaria LED", brand: "Osram", productType: null }],
      [{ id: "c1", name: "Iluminacao" }]
    );
    expect(prompt).toContain("Iluminacao");
    expect(prompt).toContain("p1 | Luminaria LED | marca: Osram | tipo: -");
    expect(prompt).toContain("atribuicoes");
    expect(prompt).toContain("Outros");
  });

  it("sem categoria existente, avisa que nao ha nenhuma ainda", () => {
    const prompt = buildClassificationPrompt([{ id: "p1", name: "X", brand: null, productType: null }], []);
    expect(prompt).toContain("nenhuma categoria existe ainda");
  });
});

describe("classifyProductsWithAi", () => {
  const originalEnv = process.env.AI_API_KEY;
  beforeEach(() => {
    process.env.AI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    process.env.AI_API_KEY = originalEnv;
    vi.unstubAllGlobals();
  });

  function mockAiResponse(content: string) {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] })
    } as Response);
  }

  it("devolve as atribuicoes da IA", async () => {
    mockAiResponse('{"atribuicoes":[{"produto_id":"p1","categoria":"Iluminacao"}]}');
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "Luminaria", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([{ productId: "p1", categoryName: "Iluminacao" }]);
  });

  it("descarta entrada com produto_id que nao estava na lista enviada", async () => {
    mockAiResponse('{"atribuicoes":[{"produto_id":"p999","categoria":"X"}]}');
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "Luminaria", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([]);
  });

  it("descarta entrada duplicada do mesmo produto (mantem so a primeira)", async () => {
    mockAiResponse(
      '{"atribuicoes":[{"produto_id":"p1","categoria":"A"},{"produto_id":"p1","categoria":"B"}]}'
    );
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "X", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([{ productId: "p1", categoryName: "A" }]);
  });

  it("sem AI_API_KEY, lanca erro", async () => {
    delete process.env.AI_API_KEY;
    await expect(
      classifyProductsWithAi([{ id: "p1", name: "X", brand: null, productType: null }], [])
    ).rejects.toThrow("AI_API_KEY");
  });

  it("resposta HTTP com erro, lanca erro", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as Response);
    await expect(
      classifyProductsWithAi([{ id: "p1", name: "X", brand: null, productType: null }], [])
    ).rejects.toThrow("Erro IA 500");
  });
});
