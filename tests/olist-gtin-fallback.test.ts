import { describe, it, expect, vi, beforeEach } from "vitest";

// Fallback de GTIN invalido: o Tiny valida o digito verificador e recusa o
// produto inteiro com 400 {campo:"gtin"}. Decisao do dono (2026-08-03): enviar
// MESMO ASSIM - na recusa por gtin, o app re-tenta UMA vez sem o campo (produto
// entra "sem GTIN" no Tiny) e avisa na tela. Nao re-tenta em outros 400.

const { olistFetch } = vi.hoisted(() => ({ olistFetch: vi.fn() }));
vi.mock("@/lib/olist-client", () => ({ olistFetch }));

import { upsertOlistProduct } from "@/lib/olist-products";

beforeEach(() => { olistFetch.mockReset(); });

const GTIN_400 = {
  ok: false,
  status: 400,
  body: {
    mensagem: "Dígito verificador do GTIN é inválido. Revise o número informado.",
    detalhes: [{ campo: "gtin", mensagem: "Dígito verificador do GTIN é inválido. Revise o número informado." }]
  }
};

const payload = {
  descricao: "Torneira Jardim",
  sku: "555",
  tipo: "S" as const,
  unidade: "UN" as const,
  gtin: "7899999999990",
  variacoes: [{ sku: "555-A", gtin: "7899999999991", grade: [{ chave: "Cor", valor: "Cromada" }] }]
};

function postBodies() {
  return olistFetch.mock.calls
    .filter((call) => call[0] === "/produtos" && (call[1] as { method?: string })?.method === "POST")
    .map((call) => (call[1] as { body: Record<string, unknown> }).body);
}

describe("fallback de GTIN invalido", () => {
  it("CREATE recusado por gtin: re-tenta sem gtin (inclusive das variacoes) e avisa", async () => {
    let posts = 0;
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") {
        posts += 1;
        return posts === 1 ? GTIN_400 : { ok: true, status: 200, body: { data: { id: 91 } } };
      }
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "create", "proj1");
    expect(result).toMatchObject({ ok: true, action: "created", olistId: 91 });
    expect(result.error).toContain("sem GTIN");
    const bodies = postBodies();
    expect(bodies).toHaveLength(2);
    expect(bodies[0].gtin).toBe("7899999999990");
    expect(bodies[1].gtin).toBeUndefined();
    expect((bodies[1].variacoes as Array<{ gtin?: string }>)[0].gtin).toBeUndefined();
  });

  it("UPDATE recusado por gtin: re-tenta o PUT sem gtin e avisa", async () => {
    let puts = 0;
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) {
        return { ok: true, status: 200, body: { data: [{ id: 77, sku: "555", tipoVariacao: "P", situacao: "A" }] } };
      }
      if (path === "/produtos/77" && opts.method === "PUT") {
        puts += 1;
        return puts === 1 ? GTIN_400 : { ok: true, status: 200, body: {} };
      }
      if (path === "/produtos/77/variacoes" || /\/produtos\/77($|\/)/.test(path)) return { ok: true, status: 200, body: {} };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "update", "proj1");
    expect(result.ok).toBe(true);
    expect(result.action).toBe("updated");
    expect(result.error).toContain("sem GTIN");
    expect(puts).toBe(2);
  });

  it("400 que NAO e de gtin: nao re-tenta", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") {
        return { ok: false, status: 400, body: { mensagem: "NCM inválido", detalhes: [{ campo: "ncm", mensagem: "NCM inválido" }] } };
      }
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "create", "proj1");
    expect(result.ok).toBe(false);
    expect(postBodies()).toHaveLength(1);
  });

  it("re-tentativa tambem falha: devolve o erro sem loop", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") return GTIN_400;
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "create", "proj1");
    expect(result.ok).toBe(false);
    expect(postBodies()).toHaveLength(2);
    expect(result.error).toContain("GTIN");
  });

  it("produto sem gtin nenhum: recusa por gtin nao dispara re-tentativa", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") return GTIN_400;
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const { gtin, variacoes, ...semGtin } = payload;
    void gtin; void variacoes;
    const result = await upsertOlistProduct(semGtin as never, "create", "proj1");
    expect(result.ok).toBe(false);
    expect(postBodies()).toHaveLength(1);
  });
});
