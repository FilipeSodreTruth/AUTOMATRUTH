import { describe, it, expect, vi, beforeEach } from "vitest";

// upsertOlistProduct + sincronizacao de anexos: o Tiny IGNORA `anexos` no corpo
// do PUT /produtos/{id} (caso real: 4 URLs validas enviadas, produto ficou com
// anexos:[]) - imagens exigem o endpoint proprio PUT /produtos/{id}/anexos.

const { olistFetch } = vi.hoisted(() => ({ olistFetch: vi.fn() }));
vi.mock("@/lib/olist-client", () => ({ olistFetch }));

import { upsertOlistProduct, syncOlistAttachments } from "@/lib/olist-products";

beforeEach(() => { olistFetch.mockReset(); });

const payload = {
  descricao: "Fita Isolante",
  sku: "1047",
  tipo: "S" as const,
  unidade: "UN" as const,
  anexos: [
    { url: "https://cdn.exemplo/a.png", externo: false },
    { url: "https://cdn.exemplo/b.jpg", externo: false }
  ]
};

function anexoCalls() {
  return olistFetch.mock.calls.filter((call) => /\/anexos$/.test(String(call[0])));
}

describe("syncOlistAttachments", () => {
  it("PUT /produtos/{id}/anexos com o array inteiro (substitui o conjunto)", async () => {
    olistFetch.mockResolvedValue({ ok: true, status: 200, body: [] });
    const err = await syncOlistAttachments(77, ["https://cdn.exemplo/a.png"], "proj1");
    expect(err).toBeNull();
    expect(olistFetch).toHaveBeenCalledWith(
      "/produtos/77/anexos",
      { method: "PUT", body: [{ url: "https://cdn.exemplo/a.png", externo: false }] },
      "proj1"
    );
  });

  it("sem links ou sem id: nao chama a API", async () => {
    expect(await syncOlistAttachments(77, [], "proj1")).toBeNull();
    expect(await syncOlistAttachments(0, ["x"], "proj1")).toBeNull();
    expect(olistFetch).not.toHaveBeenCalled();
  });

  it("falha vira mensagem legivel com o status (best-effort, nao lanca)", async () => {
    olistFetch.mockResolvedValue({ ok: false, status: 403, body: {} });
    const err = await syncOlistAttachments(77, ["https://cdn.exemplo/a.png"], "proj1");
    expect(err).toContain("anexos");
    expect(err).toContain("HTTP 403");
  });
});

describe("upsertOlistProduct + anexos", () => {
  it("CREATE ok: sincroniza os anexos do payload via endpoint proprio", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") return { ok: true, status: 200, body: { data: { id: 55 } } };
      if (path === "/produtos/55/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "create", "proj1");
    expect(result).toMatchObject({ ok: true, action: "created", olistId: 55 });
    expect(anexoCalls()).toHaveLength(1);
    expect(anexoCalls()[0][1].body).toEqual(payload.anexos);
  });

  it("UPDATE ok: sincroniza os anexos (o corpo do PUT /produtos e ignorado pelo Tiny)", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) {
        return { ok: true, status: 200, body: { data: [{ id: 88, sku: "1047", tipoVariacao: "N", situacao: "A" }] } };
      }
      if (path === "/produtos/88" && opts.method === "PUT") return { ok: true, status: 200, body: {} };
      if (path === "/produtos/88/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct({ ...payload, grade: ["Modelo"] } as never, "update", "proj1");
    expect(result).toMatchObject({ ok: true, action: "updated", olistId: 88 });
    expect(anexoCalls()).toHaveLength(1);
    // A definicao de grade pertence ao POST; PUT usa endpoints proprios de variacao.
    const update = olistFetch.mock.calls.find((call) => call[0] === "/produtos/88");
    expect(update?.[1].body).not.toHaveProperty("grade");
  });

  it("na ambiguidade bloqueia sem fazer PUT nem POST", async () => {
    olistFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        itens: [
          { id: 10, sku: "1047", tipoVariacao: "N", situacao: "A" },
          { id: 20, sku: "1047", tipoVariacao: "N", situacao: "A" }
        ]
      }
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("SKU duplicado no Olist");
    expect(olistFetch).toHaveBeenCalledTimes(1);
  });

  it("somente variacoes bloqueia sem criar produto duplicado", async () => {
    olistFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "V", situacao: "E" }] }
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("somente como variação");
    expect(olistFetch).toHaveBeenCalledTimes(1);
  });

  it("somente registro excluido bloqueia sem PUT nem POST", async () => {
    olistFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "N", situacao: "E" }] }
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("produto principal ativo");
    expect(olistFetch).toHaveBeenCalledTimes(1);
  });

  it("ausencia real do SKU segue para CREATE", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) {
        return { ok: true, status: 200, body: { itens: [] } };
      }
      if (path === "/produtos" && opts.method === "POST") {
        return { ok: true, status: 200, body: { id: 55 } };
      }
      if (path === "/produtos/55/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1");

    expect(result).toMatchObject({ ok: true, action: "created", olistId: 55 });
  });

  it("usa ID persistido somente quando o GET confirma SKU, tipo e situacao", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos/88" && !opts.method) {
        return {
          ok: true,
          status: 200,
          body: { data: { id: 88, sku: "1047", tipoVariacao: "N", situacao: "A" } }
        };
      }
      if (path === "/produtos/88" && opts.method === "PUT") {
        return { ok: true, status: 204, body: {} };
      }
      if (path === "/produtos/88/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1", 88);

    expect(result).toMatchObject({ ok: true, action: "updated", olistId: 88 });
    expect(olistFetch.mock.calls.some((call) => call[0] === "/produtos")).toBe(false);
  });

  it("ID persistido excluido cai na busca segura e nao recebe PUT", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos/88" && !opts.method) {
        return {
          ok: true,
          status: 200,
          body: { data: { id: 88, sku: "1047", tipoVariacao: "N", situacao: "E" } }
        };
      }
      if (path === "/produtos" && !opts.method) {
        return {
          ok: true,
          status: 200,
          body: { itens: [{ id: 99, sku: "1047", tipoVariacao: "N", situacao: "A" }] }
        };
      }
      if (path === "/produtos/99" && opts.method === "PUT") {
        return { ok: true, status: 204, body: {} };
      }
      if (path === "/produtos/99/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1", 88);

    expect(result).toMatchObject({ ok: true, action: "updated", olistId: 99 });
    expect(
      olistFetch.mock.calls.some(
        (call) => call[0] === "/produtos/88" && (call[1] as { method?: string }).method === "PUT"
      )
    ).toBe(false);
  });

  it.each([
    {
      nome: "produto ativo",
      body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "N", situacao: "A" }] }
    },
    {
      nome: "registro excluido",
      body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "N", situacao: "E" }] }
    },
    {
      nome: "dois produtos ativos",
      body: {
        itens: [
          { id: 10, sku: "1047", tipoVariacao: "N", situacao: "A" },
          { id: 20, sku: "1047", tipoVariacao: "N", situacao: "A" }
        ]
      }
    }
  ])("mode=create bloqueia $nome com o mesmo SKU sem escrever", async ({ body }) => {
    olistFetch.mockResolvedValueOnce({ ok: true, status: 200, body });

    const result = await upsertOlistProduct(payload as never, "create", "proj1");

    expect(result.ok).toBe(false);
    expect(olistFetch).toHaveBeenCalledTimes(1);
    expect((olistFetch.mock.calls[0][1] as { method?: string }).method).toBeUndefined();
  });

  it("mode=create bloqueia quando a consulta por SKU falha", async () => {
    olistFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      body: { mensagem: "Serviço indisponível" }
    });

    const result = await upsertOlistProduct(payload as never, "create", "proj1");

    expect(result.ok).toBe(false);
    expect(result.error).toContain("Não foi possível consultar");
    expect(olistFetch).toHaveBeenCalledTimes(1);
  });

  it.each([{ body: {} }, { body: { data: { id: 10, sku: "1047" } } }])(
    "resposta 200 malformada bloqueia em vez de criar: $body",
    async ({ body }) => {
      olistFetch.mockResolvedValueOnce({ ok: true, status: 200, body });

      const result = await upsertOlistProduct(payload as never, "update", "proj1");

      expect(result.ok).toBe(false);
      expect(result.error).toContain("resposta inválida");
      expect(olistFetch).toHaveBeenCalledTimes(1);
    }
  );

  it("resolve a marca somente depois da selecao segura e a inclui no PUT", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string; body?: unknown }) => {
      if (path === "/produtos" && !opts.method) {
        return {
          ok: true,
          status: 200,
          body: { itens: [{ id: 99, sku: "1047", tipoVariacao: "N", situacao: "A" }] }
        };
      }
      if (path === "/marcas" && !opts.method) {
        return { ok: true, status: 200, body: { itens: [{ id: 7, nome: "Marca Segura" }] } };
      }
      if (path === "/produtos/99" && opts.method === "PUT") {
        expect(opts.body).toMatchObject({ marca: { id: 7 } });
        return { ok: true, status: 204, body: {} };
      }
      if (path === "/produtos/99/anexos") return { ok: true, status: 200, body: [] };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });

    const result = await upsertOlistProduct(payload as never, "update", "proj1", undefined, "Marca Segura");

    expect(result).toMatchObject({ ok: true, action: "updated", olistId: 99 });
  });

  it("falha nos anexos NAO derruba o produto: ok true com error informativo", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") return { ok: true, status: 200, body: { id: 55 } };
      if (path === "/produtos/55/anexos") return { ok: false, status: 500, body: {} };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const result = await upsertOlistProduct(payload as never, "create", "proj1");
    expect(result.ok).toBe(true);
    expect(result.error).toContain("anexos");
    expect(result.error).toContain("HTTP 500");
  });

  it("payload sem anexos: endpoint de anexos nao e chamado", async () => {
    olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
      if (path === "/produtos" && !opts.method) return { ok: true, status: 200, body: { itens: [] } };
      if (path === "/produtos" && opts.method === "POST") return { ok: true, status: 200, body: { id: 55 } };
      throw new Error(`chamada inesperada: ${opts.method} ${path}`);
    });
    const { anexos, ...semAnexos } = payload;
    void anexos;
    const result = await upsertOlistProduct(semAnexos as never, "create", "proj1");
    expect(result.ok).toBe(true);
    expect(anexoCalls()).toHaveLength(0);
  });
});

describe("buildOlistAuthorizationUrl", () => {
  it("inclui prompt=login para forcar consentimento fresco na reconexao", async () => {
    const { buildOlistAuthorizationUrl } = await vi.importActual<typeof import("@/lib/olist-client")>("@/lib/olist-client");
    const url = new URL(buildOlistAuthorizationUrl("client-x", "state-y"));
    expect(url.searchParams.get("prompt")).toBe("login");
    expect(url.searchParams.get("client_id")).toBe("client-x");
    expect(url.searchParams.get("scope")).toBe("openid");
  });
});
