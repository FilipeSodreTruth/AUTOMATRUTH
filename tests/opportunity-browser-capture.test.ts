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
  comparableQueryUpsert,
  comparableUpdate,
  batchFindFirst,
  evidenceFindUnique,
  evidenceUpsert,
  itemFindFirst,
  transaction,
  userFindUnique
} = vi.hoisted(() => ({
  comparableCreate: vi.fn(),
  comparableFindUnique: vi.fn(),
  comparableQueryUpsert: vi.fn(),
  comparableUpdate: vi.fn(),
  batchFindFirst: vi.fn(),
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
  photoEvidenceHash: "a".repeat(64),
  profileConfirmationHash: "b".repeat(64),
  prerequisiteHash: "ee199ddb0d06af37970a6fb9df31077246cf4b9f6dd71e62d734fa6f77696b81",
  exp: Math.floor(Date.now() / 1000) + 300
};
const profile = { productCode: "6385", garmentType: "legging", features: [] };
const queries = [
  { id: "q1", queryText: "legging feminina", purpose: "tipo_publico" },
  { id: "q2", queryText: "legging suplex", purpose: "tecido_linha" },
  { id: "q3", queryText: "legging academia", purpose: "segmento_diferencial" }
];
const item = {
  id: "item-1",
  batchId: "batch-1",
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: token.photoEvidenceHash,
  profileJson: JSON.stringify(profile),
  batch: { id: "batch-1", projectId: "p1", userId: "u1", studyType: "catalog_opportunity", status: "review" },
  researchQueries: queries,
  evidences: [
    {
      source: "catalog",
      evidenceKey: "catalog-photo:item-1",
      contentHash: token.photoEvidenceHash,
      rawPayload: null
    },
    {
      source: "catalog",
      evidenceKey: "profile-confirmation:item-1",
      contentHash: token.profileConfirmationHash,
      rawPayload: JSON.stringify({
        profile,
        queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
        photoEvidenceHash: token.photoEvidenceHash,
        profileContentHash: token.profileConfirmationHash
      })
    }
  ]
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
const officialItem = {
  code: 200,
  body: {
    id: "MLB123",
    seller_id: 456,
    catalog_listing: true,
    shipping: { logistic_type: "fulfillment", free_shipping: true },
    sold_quantity: 999
  }
};

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    flowId: "flow-1",
    itemId: "item-1",
    batchId: "batch-1",
    projectId: "p1",
    userId: "u1",
    photoEvidenceHash: token.photoEvidenceHash,
    profileConfirmationHash: token.profileConfirmationHash,
    prerequisiteHash: token.prerequisiteHash,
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
  comparableQueryUpsert.mockReset().mockResolvedValue({ comparableId: "comparable-1", queryId: "q1" });
  comparableUpdate.mockReset().mockResolvedValue({ id: "comparable-1" });
  batchFindFirst.mockReset().mockResolvedValue({ id: "batch-1", status: "review" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([officialItem]), {
    status: 200,
    headers: { "content-type": "application/json" }
  })));
  transaction.mockReset().mockImplementation(async (callback) => callback({
    sourcingBatch: { findFirst: batchFindFirst },
    sourcingEvidence: { findUnique: evidenceFindUnique, upsert: evidenceUpsert },
    sourcingComparable: {
      findUnique: comparableFindUnique,
      create: comparableCreate,
      update: comparableUpdate
    },
    sourcingComparableQuery: { upsert: comparableQueryUpsert }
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
  it("recusa completed no preflight antes do multiget oficial", async () => {
    itemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...item.batch, status: "completed" } });

    const response = await POST(request(validBody()), context);

    expect(response.status).toBe(409);
    expect(fetch).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("descarta fetch bounded quando o estudo muda para completed antes da tx de persistência", async () => {
    batchFindFirst.mockResolvedValueOnce({ id: "batch-1", status: "completed" });

    const response = await POST(request(validBody()), context);

    expect(response.status).toBe(409);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(evidenceUpsert).not.toHaveBeenCalled();
    expect(comparableCreate).not.toHaveBeenCalled();
    expect(comparableUpdate).not.toHaveBeenCalled();
  });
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
    ["photoEvidenceHash ausente", { photoEvidenceHash: undefined }],
    ["profileConfirmationHash divergente", { profileConfirmationHash: "c".repeat(64) }],
    ["prerequisiteHash divergente", { prerequisiteHash: "d".repeat(64) }]
  ])("rejeita claim de identidade %s", async (_label, override) => {
    vi.mocked(verifyToken).mockResolvedValue({ ...token, ...override } as any);

    const response = await POST(request(validBody()), context);

    expect(response.status).toBe(403);
    expect(itemFindFirst).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["item", { itemId: "other" }],
    ["batch", { batchId: "other" }],
    ["project", { projectId: "other" }],
    ["user", { userId: "other" }],
    ["flow", { flowId: "other" }],
    ["photo evidence", { photoEvidenceHash: "c".repeat(64) }],
    ["profile confirmation", { profileConfirmationHash: "c".repeat(64) }],
    ["prerequisite", { prerequisiteHash: "c".repeat(64) }],
    ["query index", { queryIndex: 1 }],
    ["query text", { queryText: "outra consulta" }]
  ])("rejeita divergencia exata de %s", async (_label, override) => {
    const response = await POST(request(validBody(override)), context);

    expect(response.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["foto", { currentPhotoEvidenceHash: "c".repeat(64) }],
    ["perfil", { profileJson: JSON.stringify({ ...profile, garmentType: "short" }) }],
    ["consultas", { researchQueries: [{ ...queries[0], queryText: "consulta nova" }, ...queries.slice(1)] }]
  ])("recusa sessao stale quando a identidade atual de %s muda", async (_label, override) => {
    itemFindFirst.mockResolvedValue({ ...item, ...override });

    const response = await POST(request(validBody()), context);
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body).toEqual({
      ok: false,
      code: "stale_session",
      error: "A foto, o perfil ou as consultas mudaram. Inicie uma nova captura."
    });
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
    ["posicao zero", { cards: [{ ...card, position: 0 }] }],
    ["posicao acima do maximo", { cards: [{ ...card, position: 61 }] }],
    ["preco negativo", { cards: [{ ...card, price: -1 }] }],
    ["preco acima do maximo", { cards: [{ ...card, price: 1_000_000.01 }] }],
    ["campo de vendas", { cards: [{ ...card, sales: 10 }] }]
  ])("rejeita payload %s", async (_label, override) => {
    const response = await POST(request(validBody(override)), context);

    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejeita captura sem cards visiveis como incompleta e nao grava evidencia", async () => {
    const response = await POST(request(validBody({ cards: [] })), context);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      ok: false,
      code: "no_visible_cards",
      error: "Nenhum anuncio visivel foi capturado. Tente novamente nesta mesma busca."
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aceita os limites inclusivos de posicao e preco", async () => {
    const response = await POST(request(validBody({ cards: [{ ...card, position: 60, price: 1_000_000 }] })), context);

    expect(response.status).toBe(200);
  });

  it("persiste snapshot public_page imutavel com horario do servidor e comparable deduplicado", async () => {
    const clientCapturedAt = new Date().toISOString();
    const before = Date.now();
    const response = await POST(request(validBody({ capturedAt: clientCapturedAt })), context);
    const body = await response.json();
    const after = Date.now();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      queryIndex: 0,
      captured: 1,
      evidenceId: "evidence-1",
      officialStatus: "available"
    });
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
      photoEvidenceHash: token.photoEvidenceHash,
      profileConfirmationHash: token.profileConfirmationHash,
      prerequisiteHash: token.prerequisiteHash,
      clientCapturedAt,
      cards: [{ ...card, sponsored: null }]
    });
    expect(comparableCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        itemId: "item-1",
        queryId: "q1",
        mlItemId: "MLB123",
        permalink: card.permalink,
        title: card.title,
        price: 129.9,
        sellerId: "456",
        position: 1,
        sponsored: null,
        catalogListing: true,
        fullShipping: true,
        freeShipping: true,
        capturedAt: evidenceCreate.capturedAt
      })
    }));
    expect(fetch).toHaveBeenCalledWith(
      "https://api.mercadolibre.com/items?ids=MLB123&attributes=id%2Cseller_id%2Ccatalog_listing%2Cshipping",
      expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) })
    );
    const officialEvidence = evidenceUpsert.mock.calls.find(([call]) => call.create.source === "ml_official")?.[0].create;
    expect(officialEvidence).toMatchObject({
      batchId: "batch-1",
      itemId: "item-1",
      queryId: "q1",
      source: "ml_official",
      evidenceKey: "ml:official-items:item-1:q1",
      prerequisiteHash: token.prerequisiteHash,
      url: "https://api.mercadolibre.com/items"
    });
    expect(JSON.parse(officialEvidence.rawPayload)).toMatchObject({
      schemaVersion: "ml-official-items-v1",
      status: "available",
      requestedIds: ["MLB123"],
      results: [{
        code: 200,
        body: {
          id: "MLB123",
          seller_id: "456",
          catalog_listing: true,
          shipping: { logistic_type: "fulfillment", free_shipping: true }
        }
      }],
      missingIds: [],
      errors: []
    });
    expect(officialEvidence.rawPayload).not.toContain("sold_quantity");
    expect(comparableQueryUpsert).toHaveBeenCalledWith({
      where: { comparableId_queryId: { comparableId: "comparable-1", queryId: "q1" } },
      create: {
        comparableId: "comparable-1",
        queryId: "q1",
        firstCapturedAt: evidenceCreate.capturedAt
      },
      update: {}
    });
  });

  it("salva a captura com campos oficiais unknown quando o multiget falha", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("network unavailable"));

    const response = await POST(request(validBody()), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, captured: 1, officialStatus: "unavailable" });
    expect(comparableCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        sellerId: null,
        sponsored: null,
        catalogListing: null,
        fullShipping: null,
        freeShipping: null
      })
    }));
    const officialEvidence = evidenceUpsert.mock.calls.find(([call]) => call.create.source === "ml_official")?.[0].create;
    expect(JSON.parse(officialEvidence.rawPayload)).toMatchObject({
      status: "unavailable",
      missingIds: ["MLB123"],
      errors: [{ batchIndex: 0, code: "request_failed" }]
    });
  });

  it("preserva somente patrocinio visual positivo explicito", async () => {
    const response = await POST(request(validBody({ cards: [{ ...card, sponsored: true }] })), context);

    expect(response.status).toBe(200);
    expect(JSON.parse(evidenceUpsert.mock.calls[0][0].create.rawPayload).cards[0].sponsored).toBe(true);
    expect(comparableCreate.mock.calls[0][0].data.sponsored).toBe(true);
  });

  it("recaptura preserva a origem legada e acrescenta a nova query sem apagar as anteriores", async () => {
    comparableFindUnique.mockResolvedValue({ id: "c1", reviewedAt: null });

    const response = await POST(request(validBody({
      queryIndex: 1,
      queryText: "legging suplex",
      sourceUrl: "https://lista.mercadolivre.com.br/legging-suplex"
    })), context);

    expect(response.status).toBe(200);
    expect(comparableUpdate.mock.calls[0][0].data).not.toHaveProperty("queryId");
    expect(comparableQueryUpsert).toHaveBeenCalledWith({
      where: { comparableId_queryId: { comparableId: "c1", queryId: "q2" } },
      create: { comparableId: "c1", queryId: "q2", firstCapturedAt: expect.any(Date) },
      update: {}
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
