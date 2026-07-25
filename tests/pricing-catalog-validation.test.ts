import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validateCatalogCandidates } from "@/lib/pricing-catalog-validation";

const originalFetch = global.fetch;

beforeEach(() => {
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
});

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.AI_API_KEY;
  delete process.env.AI_MODEL;
});

function mockAiResponse(content: string, ok = true) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    json: async () => ({ choices: [{ message: { content } }] })
  }) as any;
}

describe("validateCatalogCandidates", () => {
  it("retorna so os candidatos confirmados pela IA (por indice, base 1)", async () => {
    mockAiResponse('{"matches":[2]}');
    const candidates = [{ id: "A", name: "Produto A" }, { id: "B", name: "Produto B" }];
    const result = await validateCatalogCandidates("Produto B", undefined, candidates);
    expect(result).toEqual([{ id: "B", name: "Produto B" }]);
  });

  it("nenhum candidato confirmado retorna lista vazia", async () => {
    mockAiResponse('{"matches":[]}');
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("resposta com markdown/code fence ainda e parseada", async () => {
    mockAiResponse('```json\n{"matches":[1]}\n```');
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([{ id: "A", name: "A" }]);
  });

  it("falha de rede: retorna vazio (fail-safe), nunca lanca", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("network down")) as any;
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("resposta HTTP nao-ok: retorna vazio", async () => {
    mockAiResponse('{"matches":[1]}', false);
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("JSON invalido na resposta: retorna vazio", async () => {
    mockAiResponse("nao e json");
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("sem AI_API_KEY configurada: retorna vazio sem chamar fetch", async () => {
    delete process.env.AI_API_KEY;
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("lista de candidatos vazia: retorna vazio sem chamar a IA", async () => {
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, []);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("candidato sem id/catalog_product_id e ignorado antes de chamar a IA", async () => {
    mockAiResponse('{"matches":[1]}');
    const result = await validateCatalogCandidates("X", undefined, [{ name: "Sem id" }, { id: "A", name: "A" }]);
    // so 1 candidato valido foi enviado (o com id) -> indice 1 = "A"
    expect(result).toEqual([{ id: "A", name: "A" }]);
  });

  it("candidates nao e um array: retorna vazio, nao lanca excecao", async () => {
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, null as any);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("candidates e undefined: retorna vazio, nao lanca excecao", async () => {
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, undefined as any);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
