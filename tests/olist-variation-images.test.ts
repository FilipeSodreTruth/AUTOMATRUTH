import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildOlistProductPayload, type ExportProduct } from "@/lib/olist-api-export";

const { olistFetch } = vi.hoisted(() => ({ olistFetch: vi.fn() }));
vi.mock("@/lib/olist-client", () => ({ olistFetch }));
import { upsertOlistProduct } from "@/lib/olist-products";

function product(overrides: Record<string, unknown>): ExportProduct {
  return { originalName: "Base", sku: "A", rawSpreadsheetData: "{}", images: [], aiGenerations: [],
    decisions: [], candidates: [], ...overrides } as unknown as ExportProduct;
}

function prepare() {
  return buildOlistProductPayload(product({}), [
    product({ sku: "A1", originalName: "Cor:Bege", images: [
      { slot: "2-especificacoes", status: "approved", publicUrl: "https://cdn/a1-detalhes.jpg" },
      { slot: "1-fundo-branco", status: "approved", publicUrl: "https://cdn/a1-capa.jpg" },
      { slot: "4-ambientada", status: "pending_review", publicUrl: "https://cdn/nao-aprovada.jpg" }
    ] }),
    product({ sku: "A2", originalName: "Cor:Preto", ownImages: JSON.stringify(["https://cdn/a2-propria.jpg"]),
      images: [{ slot: "1-fundo-branco", status: "approved", publicUrl: "https://cdn/ia-substituida.jpg" }] })
  ]);
}

const details = { id: 100, sku: "A", tipoVariacao: "P", situacao: "A", variacoes: [
  { id: 102, sku: "A2", grade: [{ chave: "Cor", valor: "Preto" }] },
  { id: 101, sku: "A1", grade: [{ chave: "Cor", valor: "Bege" }] }
] };

let sent: Map<string, unknown>;
beforeEach(() => {
  sent = new Map();
  olistFetch.mockReset();
  olistFetch.mockImplementation(async (path: string, opts: { method?: string; body?: unknown }) => {
    if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
    if (path === "/produtos" && opts.method === "POST") return { ok: true, status: 200, body: { id: 100 } };
    if (path === "/produtos/100" && !opts.method) return { ok: true, status: 200, body: details };
    if (opts.method === "PUT") { sent.set(path, opts.body); return { ok: true, status: 204, body: {} }; }
    throw new Error(`Unexpected ${opts.method} ${path}`);
  });
});

describe("fotos individuais das variações Olist", () => {
  it("seleciona fotos próprias ou aprovadas e mantém as fotos fora do contrato de variações", () => {
    const result = prepare();
    expect(result.variationImages).toEqual([
      { sku: "A1", links: ["https://cdn/a1-capa.jpg", "https://cdn/a1-detalhes.jpg"] },
      { sku: "A2", links: ["https://cdn/a2-propria.jpg"] }
    ]);
    expect(result.payload.anexos).toBeUndefined();
    expect(result.payload.variacoes?.every(v => !("anexos" in v))).toBe(true);
  });

  it.each(["create", "update"] as const)("%s envia fotos pelo ID da variação, mesmo com ordem diferente", async mode => {
    const { payload, variationImages } = prepare();
    const result = await upsertOlistProduct(payload, mode, "proj1", mode === "update" ? 100 : undefined, undefined, variationImages);
    expect(result).toMatchObject({ ok: true, action: mode === "create" ? "created" : "updated" });
    expect(result.error).toBeUndefined();
    expect(sent.get("/produtos/101/anexos")).toEqual([
      { url: "https://cdn/a1-capa.jpg", externo: false }, { url: "https://cdn/a1-detalhes.jpg", externo: false }
    ]);
    expect(sent.get("/produtos/102/anexos")).toEqual([{ url: "https://cdn/a2-propria.jpg", externo: false }]);
    expect(sent.has("/produtos/100/anexos")).toBe(false);
  });

  it.each([
    { name: "SKU ausente", variacoes: [{ id: 102, sku: "A2", grade: [{ chave: "Cor", valor: "Bege" }] }] },
    { name: "SKU duplicado", variacoes: [{ id: 101, sku: "A1" }, { id: 103, sku: "A1" }, { id: 102, sku: "A2" }] },
    { name: "ID inválido", variacoes: [{ id: 0, sku: "A1" }, { id: 102, sku: "A2" }] }
  ])("$name: avisa e não envia fotos ao cadastro errado", async ({ variacoes }) => {
    olistFetch.mockImplementationOnce(async () => ({ ok: true, status: 200, body: { itens: [] } }))
      .mockImplementationOnce(async () => ({ ok: true, status: 200, body: { id: 100 } }))
      .mockImplementationOnce(async () => ({ ok: true, status: 200, body: { data: { variacoes } } }));
    const { payload, variationImages } = prepare();
    const result = await upsertOlistProduct(payload, "create", "proj1", undefined, undefined, variationImages);
    expect(result.ok).toBe(true);
    expect(result.error).toContain("A1");
    expect(sent.has("/produtos/101/anexos")).toBe(false);
    expect(sent.has("/produtos/103/anexos")).toBe(false);
    expect(sent.get("/produtos/102/anexos")).toEqual([{ url: "https://cdn/a2-propria.jpg", externo: false }]);
  });

  it("falha em uma foto vira aviso e não impede a próxima variação", async () => {
    const normal = olistFetch.getMockImplementation()!;
    olistFetch.mockImplementation(async (path, opts) => path === "/produtos/101/anexos"
      ? { ok: false, status: 403, body: {} } : normal(path, opts));
    const { payload, variationImages } = prepare();
    const result = await upsertOlistProduct(payload, "create", "proj1", undefined, undefined, variationImages);
    expect(result).toMatchObject({ ok: true, action: "created" });
    expect(result.error).toContain("A1");
    expect(result.error).toContain("403");
    expect(sent.has("/produtos/102/anexos")).toBe(true);
  });

  it("falha ao consultar os IDs avisa sem tentar escrever em anexos", async () => {
    const normal = olistFetch.getMockImplementation()!;
    olistFetch.mockImplementation(async (path, opts) => path === "/produtos/100" && !opts.method
      ? { ok: false, status: 503, body: {} } : normal(path, opts));
    const { payload, variationImages } = prepare();
    const result = await upsertOlistProduct(payload, "create", "proj1", undefined, undefined, variationImages);
    expect(result.error).toContain("503");
    expect([...sent.keys()].some(path => path.endsWith("/anexos"))).toBe(false);
  });

  it("modo pular preserva os anexos existentes", async () => {
    const { payload, variationImages } = prepare();
    const result = await upsertOlistProduct(payload, "skip", "proj1", 100, undefined, variationImages);
    expect(result.action).toBe("skipped");
    expect(sent.size).toBe(0);
  });

  it("SKU repetido no app bloqueia fotos mesmo quando só uma das linhas tem imagens", async () => {
    const { payload, variationImages } = buildOlistProductPayload(product({}), [
      product({ sku: "A1", originalName: "Cor:Bege", ownImages: JSON.stringify(["https://cdn/bege.jpg"]) }),
      product({ sku: "A1", originalName: "Cor:Preto" })
    ]);
    const result = await upsertOlistProduct(payload, "create", "proj1", undefined, undefined, variationImages);
    expect(result.error).toContain("A1");
    expect(sent.has("/produtos/101/anexos")).toBe(false);
  });

  it("sem fotos na variação não apaga anexos já cadastrados", async () => {
    const { payload, variationImages } = buildOlistProductPayload(product({}), [product({ sku: "A1", originalName: "Cor:Bege" })]);
    await upsertOlistProduct(payload, "update", "proj1", 100, undefined, variationImages);
    expect([...sent.keys()].some(path => path.endsWith("/anexos"))).toBe(false);
  });
});
