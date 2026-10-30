vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:async()=>({configured:false,connected:false,needsReconnect:false,grantedScopes:[]})}));
const officialState = vi.hoisted(()=>({connected:false,needsReconnect:false,connectedAt:null}));
vi.mock("@/lib/assistant/bling-mcp/auth", () => ({getOfficialBlingStatus:async()=>officialState}));
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  project: vi.fn(),
  products: vi.fn(),
  logs: vi.fn(),
  count: vi.fn(),
  summary: vi.fn(),
  connection: vi.fn(),
  bling: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ getSessionUser: mocks.session }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: mocks.project }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findFirst: mocks.summary },
    projectBlingApp: { findUnique: mocks.connection },
    productReview: {
      findMany: mocks.products,
      findFirst: mocks.products,
      count: mocks.count,
    },
    webhookLog: { findMany: mocks.logs },
  },
}));
vi.mock("@/lib/bling-client", () => ({ blingFetch: mocks.bling }));
import { requireAssistantAccess } from "@/lib/assistant/access";
import { executeReadTool, lookupProducts } from "@/lib/assistant/read-tools";
const context = { projectId: "p1", userId: "u1" };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ id: "u1", role: "operador" });
  mocks.project.mockResolvedValue({ id: "p1", erp: "bling" });
  mocks.products.mockResolvedValue([]);
});
describe("assistant authorization", () => {
  it.each(["cliente", "unknown"])("rejects role %s", async (role) => {
    mocks.session.mockResolvedValue({ id: "u1", role });
    await expect(requireAssistantAccess()).rejects.toMatchObject({
      status: 403,
    });
  });
  it("rejects another project and archived projects", async () => {
    await expect(requireAssistantAccess("p2")).rejects.toMatchObject({
      status: 403,
    });
    mocks.project.mockResolvedValue({ id: "p1", archivedAt: new Date() });
    await expect(requireAssistantAccess()).rejects.toMatchObject({
      status: 403,
    });
  });
});
describe("closed read tools", () => {
  it.each([{ projectId: "p2" }, { url: "https://evil" }, { method: "POST" }])(
    "rejects untrusted routing arguments %j",
    async (args) => {
      await expect(
        executeReadTool(context, "search_products", {
          source: "local",
          ...args,
        }),
      ).rejects.toThrow();
      expect(mocks.products).not.toHaveBeenCalled();
    },
  );
  it("scopes local products and projects only selected fields", async () => {
    mocks.products.mockResolvedValue([
      {
        id: "x",
        sku: "A",
        gtin: null,
        originalName: "Name",
        status: "pending",
        accessToken: "secret",
      },
    ]);
    const result = await lookupProducts(context, { source: "local", sku: "A" });
    expect(mocks.products.mock.calls[0][0].where).toMatchObject({
      projectId: "p1",
      sku: "A",
    });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.complete).toBe(true);
  });
  it("uses GET, filters exact SKU and stops after five pages as incomplete", async () => {
    mocks.bling.mockResolvedValue({
      ok: true,
      body: {
        data: Array.from({ length: 100 }, (_, id) => ({
          id,
          codigo: id === 0 ? "A" : "AB",
          nome: "Name",
          accessToken: "secret",
        })),
      },
    });
    const result = await lookupProducts(context, { source: "bling", sku: "A" });
    expect(mocks.bling).toHaveBeenCalledTimes(5);
    for (const call of mocks.bling.mock.calls) {
      expect(call[1]).toMatchObject({
        method: "GET",
        timeoutMs: 3000,
        retry: false,
      });
      expect(call[2]).toBe("p1");
    }
    expect(result.complete).toBe(false);
    expect(result.products.every((p) => p.sku === "A")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret");
  });
  it("reports upstream error as incomplete without leaking secrets", async () => {
    mocks.bling.mockRejectedValue(
      new Error("Bearer super-secret https://credentials"),
    );
    const result = await lookupProducts(context, { source: "bling" });
    expect(result.complete).toBe(false);
    expect(result.error).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain("super-secret");
  });
  it("only returns linked logs and never raw errors or credentials", async () => {
    mocks.products.mockResolvedValue({ id: "x" });
    mocks.logs.mockResolvedValue([
      {
        id: "linked",
        projectId: "p1",
        productReviewId: "x",
        status: "error",
        type: "bling",
        error: "Bearer secret",
        payload: "token",
        url: "secret",
      },
      { id: "orphan", projectId: null, productReviewId: null, status: "error" },
    ]);
    const result = await executeReadTool(context, "get_product_errors", {
      id: "x",
    });
    expect(mocks.logs.mock.calls[0][0].where.productReview.projectId).toBe(
      "p1",
    );
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(JSON.stringify(result)).not.toContain("orphan");
  });
});

it("preserves useful error diagnostics while stripping secrets", async () => {
  mocks.products.mockResolvedValue({ id: "x" });
  mocks.logs.mockResolvedValue([
    {
      id: "e",
      productReviewId: "x",
      error:
        "Campo NCM obrigatório; Authorization: Bearer abc-secret; access_token=tok-secret",
      response: JSON.stringify({
        error: {
          description: "GTIN inválido",
          fields: [{ msg: "Campo SKU obrigatório", element: "codigo" }],
        },
        accessToken: "raw-secret",
      }),
    },
  ]);
  const result: any = await executeReadTool(context, "get_product_errors", {
    id: "x",
  });
  expect(result.checkedAt).toBeTruthy();
  const output = JSON.stringify(result);
  expect(output).toContain("Campo NCM obrigatório");
  expect(output).toContain("GTIN inválido");
  expect(output).not.toContain("abc-secret");
  expect(output).not.toContain("tok-secret");
  expect(output).not.toContain("raw-secret");
});
it("returns project context and safe connection summary", async () => {
  mocks.summary.mockResolvedValue({ name: "Projeto", description: "Contexto" });
  mocks.connection.mockResolvedValue({
    accountName: "Conta",
    accessToken: "secret",
    refreshToken: "secret",
    expiresAt: new Date(Date.now() + 3600000),
  });
  mocks.count.mockResolvedValue(4);
  const result: any = await executeReadTool(context, "project_summary", {});
  expect(result.name).toBe("Projeto");
  expect(result.bling.connected).toBe(true);
  expect(JSON.stringify(result)).not.toContain("secret");
});
it("não confunde token válido sem credenciais de renovação local com conta não configurada", async () => {
  mocks.summary.mockResolvedValue({ name: "Mega10", description: null });
  mocks.count.mockResolvedValue(45);
  mocks.connection.mockResolvedValue({
    accessToken: "read-token",
    refreshToken: "preview-disabled",
    expiresAt: new Date(Date.now() + 3600000),
    clientId: null,
    clientSecret: null,
    accountName: null,
  });
  const result: any = await executeReadTool(context, "project_summary", {});
  expect(result.bling.connected).toBe(true);
  expect(result.bling).not.toHaveProperty("configured");
  expect(result.bling.note).toContain("consultas");
  expect(result.localCatalog).toMatchObject({ total: 45, source: "local" });
});
it("expõe contagem local separada da conta Bling", async () => {
  mocks.count.mockResolvedValue(45);
  const result: any = await executeReadTool(context, "count_products", {
    source: "local",
  });
  expect(result).toMatchObject({ source: "local", total: 45, complete: true });
  expect(mocks.bling).not.toHaveBeenCalled();
});
it("usa os filtros da tela Produtos do Bling por padrão em vez de incluir excluídos", async () => {
  vi.useFakeTimers();
  try {
    mocks.bling.mockImplementation(async (_path, options) => {
      const { pagina, criterio, tipo } = options.query;
      const total = tipo === "T" ? 265 : criterio === 5 ? 50 : 44;
      return {
        ok: true,
        body: {
          data: Array.from(
            { length: Math.max(0, Math.min(100, total - (pagina - 1) * 100)) },
            (_, i) => ({ id: (pagina - 1) * 100 + i + 1 }),
          ),
        },
      };
    });
    const pending = executeReadTool(context, "count_products", {
      source: "bling",
    });
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject({
      source: "bling",
      total: 44,
      complete: true,
    });
  } finally {
    vi.useRealTimers();
  }
});
it.each([
  { current: 44, excluded: 6, all: 50 },
  { current: 71, excluded: 9, all: 80 },
])("contextualiza o total amplo com contagens verificadas por situação: %j", async (totals) => {
  vi.useFakeTimers();
  try {
    mocks.bling.mockImplementation(async (_path, options) => {
      const { pagina, criterio, tipo } = options.query;
      expect(tipo).toBe("C");
      const total = criterio === 1 ? totals.current : criterio === 4 ? totals.excluded : totals.all;
      return { ok: true, body: { data: Array.from(
        { length: Math.max(0, Math.min(100, total - (pagina - 1) * 100)) },
        (_, i) => ({ id: (pagina - 1) * 100 + i + 1 }),
      ) } };
    });
    const pending = executeReadTool(context, "count_products", {
      source: "bling", status: "all", kind: "parents",
    });
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject({
      total: totals.all, complete: true,
      filters: { status: "all", kind: "parents" },
      statusBreakdown: {
        current: { total: totals.current, complete: true },
        excluded: { total: totals.excluded, complete: true },
        all: { total: totals.all, complete: true },
      },
      reconciliation: { consistent: true, difference: totals.excluded },
    });
  } finally { vi.useRealTimers(); }
});
it.each(["failed", "inconsistent"])("não atribui uma divergência aos excluídos com contexto %s", async (scenario) => {
  vi.useFakeTimers();
  try {
    mocks.bling.mockImplementation(async (_path, options) => {
      const { pagina, criterio } = options.query;
      if (scenario === "failed" && criterio === 4) return { ok: false, body: {} };
      const total = criterio === 1 ? 71 : criterio === 4 ? 8 : 80;
      return { ok: true, body: { data: Array.from(
        { length: pagina === 1 ? total : 0 }, (_, i) => ({ id: i + 1 }),
      ) } };
    });
    const pending = executeReadTool(context, "count_products", { source: "bling", status: "all" });
    await vi.runAllTimersAsync();
    const result: any = await pending;
    expect(result).toMatchObject({ total: 80, complete: true });
    if (scenario === "failed") {
      expect(result.statusBreakdown.excluded).toMatchObject({ total: null, complete: false });
      expect(result.reconciliation).toBeNull();
    } else {
      expect(result.reconciliation).toMatchObject({ consistent: false, difference: 9 });
    }
  } finally { vi.useRealTimers(); }
});
it("interrompe contexto complementar depois de falha na contagem principal", async () => {
  mocks.bling.mockResolvedValue({ ok: false, body: {} });
  const result: any = await executeReadTool(context, "count_products", { source: "bling" });
  expect(result).toMatchObject({ total: null, complete: false, reconciliation: null });
  expect(result.statusBreakdown.excluded).toMatchObject({ total: null, complete: false });
  expect(mocks.bling).toHaveBeenCalledTimes(1);
});
it("cancela a contagem sem iniciar recortes complementares", async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    mocks.bling.mockImplementation(() => new Promise(() => {}));
    const pending = executeReadTool(context, "count_products", { source: "bling" }, { signal: controller.signal });
    const rejection = expect(pending).rejects.toThrow();
    controller.abort();
    await vi.runAllTimersAsync();
    await rejection;
    expect(mocks.bling.mock.calls.length).toBeLessThanOrEqual(1);
  } finally { vi.useRealTimers(); }
});
it("enriches list results missing GTIN via bounded GET detail reads", async () => {
  mocks.bling
    .mockResolvedValueOnce({
      ok: true,
      body: { data: [{ id: 1, codigo: "A", nome: "Name" }] },
    })
    .mockResolvedValueOnce({
      ok: true,
      body: { data: { id: 1, codigo: "A", nome: "Name", gtin: "123" } },
    });
  const result = await lookupProducts(context, {
    source: "bling",
    gtin: "123",
  });
  expect(result.complete).toBe(true);
  expect(result.products[0]?.gtin).toBe("123");
  expect(mocks.bling.mock.calls[1]).toEqual([
    "/produtos/1",
    { method: "GET", timeoutMs: 3000, retry: false },
    "p1",
  ]);
});
it("marks missing GTIN detail failures incomplete rather than absence", async () => {
  mocks.bling
    .mockResolvedValueOnce({
      ok: true,
      body: { data: [{ id: 1, codigo: "A", nome: "Name" }] },
    })
    .mockResolvedValueOnce({ ok: false, body: {} });
  expect(
    (await lookupProducts(context, { source: "bling", gtin: "123" })).complete,
  ).toBe(false);
});
it("returns checkedAt and navigation URL for product details", async () => {
  mocks.products.mockResolvedValue({ id: "x", originalName: "Name" });
  const result: any = await executeReadTool(context, "get_product", {
    id: "x",
  });
  expect(result.checkedAt).toBeTruthy();
  expect(result.product.url).toBe("/products/x");
});
it.each([
  null,
  { id: 1, nome: "Product" },
  { id: 1, nome: "Product", codigo: 7 },
])("never confirms absence from malformed SKU records %j", async (item) => {
  mocks.bling.mockResolvedValue({ ok: true, body: { data: [item] } });
  expect(
    (await lookupProducts(context, { source: "bling", sku: "001a" })).complete,
  ).toBe(false);
});
it("rejects malformed detail body rather than confirming GTIN absence", async () => {
  mocks.bling
    .mockResolvedValueOnce({
      ok: true,
      body: { data: [{ id: 1, codigo: "A", nome: "Name" }] },
    })
    .mockResolvedValueOnce({ ok: true, body: { data: { gtin: "123" } } });
  expect(
    (await lookupProducts(context, { source: "bling", gtin: "123" })).complete,
  ).toBe(false);
});
it("redacts entire quoted secrets including escaped quotes and whitespace", async () => {
  mocks.products.mockResolvedValue({ id: "x" });
  mocks.logs.mockResolvedValue([
    {
      id: "e",
      productReviewId: "x",
      error:
        "Campo NCM obrigatório " +
        JSON.stringify({
          password: "correct horse battery staple",
          client_secret: 'abc "def" ghi',
          access_token: "one two",
        }),
    },
  ]);
  const result = JSON.stringify(
    await executeReadTool(context, "get_product_errors", { id: "x" }),
  );
  expect(result).toContain("Campo NCM obrigatório");
  for (const word of ["horse", "staple", "def", "ghi", "two"])
    expect(result).not.toContain(word);
});
it.each(["789 1234567895", "789.1234567895", "789-1234567895"])(
  "matches normalized remote GTIN %s",
  async (gtin) => {
    mocks.bling.mockResolvedValue({
      ok: true,
      body: { data: [{ id: 1, codigo: "A", nome: "Name", gtin }] },
    });
    const result = await lookupProducts(context, {
      source: "bling",
      gtin: "7891234567895",
    });
    expect(result.products).toHaveLength(1);
    expect(result.complete).toBe(true);
  },
);
it("matches normalized local GTIN while bounding candidate enumeration", async () => {
  mocks.products.mockResolvedValue([
    { id: "x", sku: "A", gtin: "0789.123-456", originalName: "Name" },
  ]);
  const result = await lookupProducts(context, {
    source: "local",
    gtin: "0789123456",
  });
  expect(result.products).toHaveLength(1);
  expect(mocks.products.mock.calls[0][0].where.gtin).toEqual({ not: null });
  expect(mocks.products.mock.calls[0][0].take).toBe(101);
});
it("stops pagination after cancellation during first page", async () => {
  const controller = new AbortController();
  mocks.bling.mockImplementationOnce(async () => {
    controller.abort();
    return {
      ok: true,
      body: {
        data: Array.from({ length: 100 }, (_, i) => ({
          id: i + 1,
          codigo: "A",
          nome: "Name",
        })),
      },
    };
  });
  const result = await lookupProducts(
    context,
    { source: "bling", sku: "A" },
    { signal: controller.signal },
  );
  expect(result.complete).toBe(false);
  expect(mocks.bling).toHaveBeenCalledTimes(1);
});
it("stops detail reads after cancellation during a detail request", async () => {
  const controller = new AbortController();
  mocks.bling
    .mockResolvedValueOnce({
      ok: true,
      body: {
        data: [
          { id: 1, codigo: "A", nome: "Name" },
          { id: 2, codigo: "B", nome: "Name" },
        ],
      },
    })
    .mockImplementationOnce(async () => {
      controller.abort();
      return {
        ok: true,
        body: { data: { id: 1, codigo: "A", nome: "Name", gtin: "123" } },
      };
    });
  const result = await lookupProducts(
    context,
    { source: "bling", gtin: "123" },
    { signal: controller.signal },
  );
  expect(result.complete).toBe(false);
  expect(mocks.bling).toHaveBeenCalledTimes(2);
});

it("rejects assistant access for Olist projects", async () => {
  mocks.project.mockResolvedValue({ id: "p1", erp: "olist" });
  await expect(requireAssistantAccess()).rejects.toMatchObject({
    status: 403,
    message: "Assistente disponível para projetos Bling.",
  });
});
it("uses current official Bling identifier filters and includes all statuses", async () => {
  mocks.bling.mockResolvedValue({ ok: true, body: { data: [] } });
  await lookupProducts(context, {
    source: "bling",
    sku: "001A",
    gtin: "0789.123",
  });
  expect(mocks.bling.mock.calls[0][1].query).toEqual({
    pagina: 1,
    limite: 100,
    criterio: 5,
    "codigos[]": "001A",
    "gtins[]": "0789123",
  });
});


it("nunca consulta a conta REST quando o MCP oficial está conectado ou exige reconexão", async () => {
  for (const connected of [true, false]) {
    officialState.connected = connected;
    officialState.needsReconnect = !connected;
    try {
      for (const [name,args] of [
        ["count_products",{source:"bling"}],
        ["search_products",{source:"bling",sku:"TEST"}],
        ["get_product",{source:"bling",id:"123"}],
      ] as const) {
        const result = await executeReadTool({projectId:"p",userId:"u"},name,args) as {complete:boolean};
        expect(result.complete).toBe(false);
      }
      expect(mocks.bling).not.toHaveBeenCalled();
    } finally { officialState.connected=false; officialState.needsReconnect=false; }
  }
});
