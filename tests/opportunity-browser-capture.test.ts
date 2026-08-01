import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-token", () => ({
  AUTH_TOKEN_VERSION: 1,
  SESSION_COOKIE: "automatruth_session",
  verifyToken: vi.fn()
}));

const {
  comparableCreate,
  comparableFindUnique,
  comparableUpdate,
  evidenceFindUnique,
  evidenceUpsert,
  itemFindFirst,
  transaction,
  userFindUnique
} = vi.hoisted(() => ({
  comparableCreate: vi.fn(),
  comparableFindUnique: vi.fn(),
  comparableUpdate: vi.fn(),
  evidenceFindUnique: vi.fn(),
  evidenceUpsert: vi.fn(),
  itemFindFirst: vi.fn(),
  transaction: vi.fn(),
  userFindUnique: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: itemFindFirst },
    user: { findUnique: userFindUnique },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/opportunities/items/[id]/browser-capture/route";
import { verifyToken } from "@/lib/auth-token";
import { middleware } from "@/middleware";

const token = {
  scope: "extension_opportunity_research",
  version: 1,
  sub: "u1",
  projectId: "p1",
  batchId: "batch-1",
  itemId: "item-1",
  flowId: "flow-1",
  exp: Math.floor(Date.now() / 1000) + 300
};
const queries = [
  { id: "q1", queryText: "legging feminina", purpose: "tipo_publico" },
  { id: "q2", queryText: "legging suplex", purpose: "tecido_linha" },
  { id: "q3", queryText: "legging academia", purpose: "segmento_diferencial" }
];
const item = {
  id: "item-1",
  batchId: "batch-1",
  batch: { id: "batch-1", projectId: "p1", userId: "u1", studyType: "catalog_opportunity" },
  researchQueries: queries
};
const card = {
  id: "MLB123",
  permalink: "https://produto.mercadolivre.com.br/MLB-123-legging",
  title: "Legging feminina",
  price: 129.9,
  position: 1,
  sponsored: false,
  catalogListing: false,
  fullShipping: true,
  freeShipping: true,
  sellerId: null,
  rawText: "Legging feminina R$ 129,90 Frete gratis FULL"
};

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    flowId: "flow-1",
    itemId: "item-1",
    batchId: "batch-1",
    projectId: "p1",
    userId: "u1",
    queryIndex: 0,
    queryText: "legging feminina",
    sourceUrl: "https://lista.mercadolivre.com.br/legging-feminina",
    capturedAt: new Date().toISOString(),
    cards: [card],
    ...overrides
  };
}

function request(body: Record<string, unknown>, bearer = "signed-secret") {
  return new Request("https://app.example/api/opportunities/items/item-1/browser-capture", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${bearer}`
    },
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "item-1" }) };

beforeEach(() => {
  vi.mocked(verifyToken).mockReset().mockResolvedValue(token as any);
  itemFindFirst.mockReset().mockResolvedValue(item);
  userFindUnique.mockReset().mockResolvedValue({ id: "u1", role: "admin" });
  evidenceUpsert.mockReset().mockResolvedValue({ id: "evidence-1" });
  evidenceFindUnique.mockReset().mockResolvedValue(null);
  comparableFindUnique.mockReset().mockResolvedValue(null);
  comparableCreate.mockReset().mockResolvedValue({ id: "comparable-1" });
  comparableUpdate.mockReset().mockResolvedValue({ id: "comparable-1" });
  transaction.mockReset().mockImplementation(async (callback) => callback({
    sourcingEvidence: { findUnique: evidenceFindUnique, upsert: evidenceUpsert },
    sourcingComparable: {
      findUnique: comparableFindUnique,
      create: comparableCreate,
      update: comparableUpdate
    }
  }));
});

describe("middleware do callback de oportunidade", () => {
  it("aceita somente bearer do novo scope no caminho dinamico exato", async () => {
    const allowed = await middleware(new NextRequest(
      "https://app.example/api/opportunities/items/item-1/browser-capture",
      { headers: { authorization: "Bearer signed-secret" } }
    ));
    vi.mocked(verifyToken).mockResolvedValue({ scope: "extension", exp: token.exp } as any);
    const oldScope = await middleware(new NextRequest(
      "https://app.example/api/opportunities/items/item-1/browser-capture",
      { headers: { authorization: "Bearer old-secret" } }
    ));

    expect(allowed.headers.get("x-middleware-next")).toBe("1");
    expect(oldScope.status).toBe(401);
  });
});

describe("POST /api/opportunities/items/:id/browser-capture", () => {
  it("rejeita token expirado, versao antiga e scope antigo", async () => {
    vi.mocked(verifyToken).mockResolvedValueOnce(null);
    const expired = await POST(request(validBody()), context);
    vi.mocked(verifyToken).mockResolvedValueOnce({ ...token, version: 0 } as any);
    const oldVersion = await POST(request(validBody()), context);
    vi.mocked(verifyToken).mockResolvedValueOnce({ ...token, scope: "extension" } as any);
    const oldScope = await POST(request(validBody()), context);

    expect([expired.status, oldVersion.status, oldScope.status]).toEqual([401, 401, 401]);
    expect(itemFindFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["item", { itemId: "other" }],
    ["batch", { batchId: "other" }],
    ["project", { projectId: "other" }],
    ["user", { userId: "other" }],
    ["flow", { flowId: "other" }],
    ["query index", { queryIndex: 1 }],
    ["query text", { queryText: "outra consulta" }]
  ])("rejeita divergencia exata de %s", async (_label, override) => {
    const response = await POST(request(validBody(override)), context);

    expect(response.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("revalida administrador e propriedade atual do estudo", async () => {
    userFindUnique.mockResolvedValueOnce({ id: "u1", role: "operador" });
    const notAdmin = await POST(request(validBody()), context);
    userFindUnique.mockResolvedValue({ id: "u1", role: "admin" });
    itemFindFirst.mockResolvedValue({ ...item, batch: { ...item.batch, projectId: "p2" } });
    const wrongProject = await POST(request(validBody()), context);

    expect([notAdmin.status, wrongProject.status]).toEqual([403, 403]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["sem capturedAt", { capturedAt: undefined }],
    ["URL externa", { sourceUrl: "https://evil.example/legging-feminina" }],
    ["URL HTTP", { sourceUrl: "http://lista.mercadolivre.com.br/legging-feminina" }],
    ["posicao duplicada", { cards: [card, { ...card, id: "MLB124", permalink: "https://produto.mercadolivre.com.br/MLB-124", position: 1 }] }],
    ["preco negativo", { cards: [{ ...card, price: -1 }] }],
    ["campo de vendas", { cards: [{ ...card, sales: 10 }] }]
  ])("rejeita payload %s", async (_label, override) => {
    const response = await POST(request(validBody(override)), context);

    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("persiste snapshot public_page imutavel com horario do servidor e comparable deduplicado", async () => {
    const clientCapturedAt = new Date().toISOString();
    const before = Date.now();
    const response = await POST(request(validBody({ capturedAt: clientCapturedAt })), context);
    const body = await response.json();
    const after = Date.now();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, queryIndex: 0, captured: 1, evidenceId: "evidence-1" });
    const evidenceCreate = evidenceUpsert.mock.calls[0][0].create;
    expect(evidenceCreate).toMatchObject({
      batchId: "batch-1",
      itemId: "item-1",
      queryId: "q1",
      source: "public_page",
      evidenceKey: "ml:public-page:item-1:q1",
      url: "https://lista.mercadolivre.com.br/legging-feminina"
    });
    expect(evidenceCreate.capturedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(evidenceCreate.capturedAt.getTime()).toBeLessThanOrEqual(after);
    expect(JSON.parse(evidenceCreate.rawPayload)).toEqual({
      flowId: "flow-1",
      queryIndex: 0,
      queryText: "legging feminina",
      clientCapturedAt,
      cards: [card]
    });
    expect(comparableCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        itemId: "item-1",
        queryId: "q1",
        mlItemId: "MLB123",
        permalink: card.permalink,
        title: card.title,
        price: 129.9,
        position: 1,
        capturedAt: evidenceCreate.capturedAt
      })
    });
  });

  it("retry identico usa o mesmo snapshot e nao altera comparable revisado", async () => {
    comparableFindUnique.mockResolvedValue({ id: "c1", reviewedAt: new Date("2026-08-01T10:00:00Z") });

    const response = await POST(request(validBody()), context);

    expect(response.status).toBe(200);
    expect(evidenceUpsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
    expect(comparableCreate).not.toHaveBeenCalled();
    expect(comparableUpdate).not.toHaveBeenCalled();
  });

  it("retry identico nao altera nem mesmo comparable ainda nao revisado", async () => {
    evidenceFindUnique.mockResolvedValue({ id: "evidence-existing" });
    comparableFindUnique.mockResolvedValue({ id: "c1", reviewedAt: null });

    const response = await POST(request(validBody()), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.evidenceId).toBe("evidence-existing");
    expect(comparableFindUnique).not.toHaveBeenCalled();
    expect(comparableCreate).not.toHaveBeenCalled();
    expect(comparableUpdate).not.toHaveBeenCalled();
  });
});
