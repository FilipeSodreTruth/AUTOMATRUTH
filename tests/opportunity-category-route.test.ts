import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  batchFindFirst,
  evidenceFindFirst,
  evidenceUpsert,
  evidenceUpdateMany,
  itemFindFirst,
  itemFindUnique,
  itemUpdateMany,
  queryDeleteMany,
  queryCreateMany,
  comparableUpdateMany,
  outerEvidenceFindMany,
  transaction
} = vi.hoisted(() => {
  const batchFindFirst = vi.fn();
  const evidenceFindFirst = vi.fn();
  const evidenceUpsert = vi.fn();
  const evidenceUpdateMany = vi.fn();
  const itemFindUnique = vi.fn();
  const itemUpdateMany = vi.fn();
  const queryDeleteMany = vi.fn();
  const queryCreateMany = vi.fn();
  const comparableUpdateMany = vi.fn();
  const outerEvidenceFindMany = vi.fn();
  return {
    batchFindFirst,
    evidenceFindFirst,
    evidenceUpsert,
    evidenceUpdateMany,
    itemFindFirst: vi.fn(),
    itemFindUnique,
    itemUpdateMany,
    queryDeleteMany,
    queryCreateMany,
    comparableUpdateMany,
    outerEvidenceFindMany,
    transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingBatch: { findFirst: batchFindFirst },
      sourcingItem: { findUnique: itemFindUnique, updateMany: itemUpdateMany },
      sourcingResearchQuery: { deleteMany: queryDeleteMany, createMany: queryCreateMany },
      sourcingComparable: { updateMany: comparableUpdateMany },
      sourcingEvidence: { findFirst: evidenceFindFirst, upsert: evidenceUpsert, updateMany: evidenceUpdateMany }
    }))
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: itemFindFirst },
    sourcingEvidence: { findMany: outerEvidenceFindMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/opportunities/items/[id]/category/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", role: "admin" };
const project = { id: "project-1" };
const batch = {
  id: "study-1",
  projectId: project.id,
  userId: admin.id,
  studyType: "catalog_opportunity",
  status: "review"
};
const item = {
  id: "item-1",
  batchId: batch.id,
  sourceCode: "6385",
  brand: "Marca A",
  segment: "feminino plus size",
  garmentType: "legging",
  fabricLine: "suplex",
  sizesJson: '["G"]',
  colorsJson: '["preto"]',
  rawRow: null,
  profileJson: JSON.stringify({
    productCode: "6385",
    brand: "Marca A",
    brandDemandSelected: false,
    garmentType: "legging",
    audience: "feminino plus size",
    fabricLine: "suplex",
    sizes: ["G"],
    colors: ["preto"],
    features: []
  }),
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: "f".repeat(64),
  researchStatus: "review",
  researchPrerequisiteHash: "old-prerequisite",
  researchQueries: [
    { id: "q1", queryText: "legging feminina plus size", purpose: "tipo_publico" },
    { id: "q2", queryText: "legging academia plus size", purpose: "segmento_diferencial" },
    { id: "q3", queryText: "calça legging suplex feminina", purpose: "tecido_linha" }
  ],
  categoryId: "MLB123",
  categoryStatus: "suggested",
  batch
};
const context = { params: Promise.resolve({ id: item.id }) };

function request(body: unknown) {
  return new Request("http://localhost/api/opportunities/items/item-1/category", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  itemFindFirst.mockResolvedValue(item);
  itemFindUnique.mockResolvedValue(item);
  batchFindFirst.mockResolvedValue({ id: batch.id, status: "review" });
  evidenceFindFirst.mockResolvedValue({ id: "official-1", contentHash: "a".repeat(64) });
  itemUpdateMany.mockResolvedValue({ count: 1 });
  queryDeleteMany.mockResolvedValue({ count: 3 });
  queryCreateMany.mockResolvedValue({ count: 3 });
  comparableUpdateMany.mockResolvedValue({ count: 12 });
  evidenceUpdateMany.mockResolvedValue({ count: 5 });
  evidenceUpsert.mockResolvedValue({ id: "audit-1" });
  outerEvidenceFindMany.mockResolvedValue([]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    id: "MLB456",
    name: "Calças femininas",
    path_from_root: [
      { id: "MLB1430", name: "Roupas e Acessórios" },
      { id: "MLB456", name: "Calças femininas" }
    ],
    settings: { listing_allowed: true },
    secret_field: "discard-me"
  }), { status: 200, headers: { "content-type": "application/json", "content-length": "256" } })));
});

describe("POST /api/opportunities/items/:id/category", () => {
  it("recusa completed no preflight antes de fetch ou tx", async () => {
    itemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...batch, status: "completed" } });

    const response = await POST(request({ action: "correct", categoryId: "MLB456" }), context);

    expect(response.status).toBe(409);
    expect(fetch).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("confirma a sugestão atual com evidência persistida e auditoria, sem aceitar outro ID", async () => {
    const response = await POST(request({ action: "confirm", categoryId: "MLB123" }), context);

    expect(response.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
    expect(evidenceFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        itemId: item.id,
        source: "ml_official",
        evidenceKey: "ml:category:MLB123",
        staleAt: null
      })
    }));
    expect(evidenceUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        source: "human_correction",
        evidenceKey: `category-confirmation:${item.id}`,
        rawPayload: expect.stringContaining('"reviewedByEmail":"admin@example.com"')
      }),
      update: {}
    }));
    const audit = evidenceUpsert.mock.calls[0][0].create;
    const promotedHash = createHash("sha256").update(JSON.stringify({
      photoEvidenceHash: item.currentPhotoEvidenceHash,
      profileConfirmationHash: "a".repeat(64),
      categoryConfirmationHash: audit.contentHash,
      queries: item.researchQueries
    })).digest("hex");
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: batch.id, categoryId: "MLB123" },
      data: { categoryStatus: "confirmed", researchPrerequisiteHash: promotedHash }
    });
    expect(queryDeleteMany).not.toHaveBeenCalled();
  });

  it("não confirma categoria sem a evidência oficial exata e vigente", async () => {
    evidenceFindFirst.mockResolvedValueOnce(null);

    const response = await POST(request({ action: "confirm", categoryId: "MLB123" }), context);

    expect(response.status).toBe(409);
    expect(itemUpdateMany).not.toHaveBeenCalled();
    expect(evidenceUpsert).not.toHaveBeenCalled();
  });

  it.each(["MLA123", "MLB", "MLB123x", "../../MLB123"])('rejeita ID arbitrário "%s" sem prova externa', async (categoryId) => {
    const response = await POST(request({ action: "correct", categoryId }), context);

    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("corrige somente após endpoint oficial bounded e invalida dependentes atomicamente", async () => {
    const response = await POST(request({ action: "correct", categoryId: "MLB456" }), context);

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledWith("https://api.mercadolibre.com/categories/MLB456", expect.objectContaining({
      method: "GET",
      headers: { accept: "application/json" },
      signal: expect.any(AbortSignal)
    }));
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: batch.id, categoryId: "MLB123" },
      data: expect.objectContaining({
        categoryId: "MLB456",
        categoryStatus: "confirmed",
        researchStatus: "pending",
        researchError: null,
        researchLeaseGeneration: { increment: 1 },
        researchLeaseStartedAt: null,
        researchPrerequisiteHash: null,
        analysis: null,
        demandLevel: null,
        competitionLevel: null,
        priceEvidenceJson: null,
        evidenceConfidence: null,
        conclusion: null,
        conclusionReasons: null,
        score: null,
        analyzedAt: null
      })
    });
    expect(queryDeleteMany).toHaveBeenCalledWith({ where: { itemId: item.id } });
    expect(queryCreateMany).toHaveBeenCalledWith({
      data: [
        { itemId: item.id, queryText: "legging feminina plus size", purpose: "tipo_publico", status: "pending" },
        { itemId: item.id, queryText: "legging academia plus size", purpose: "segmento_diferencial", status: "pending" },
        { itemId: item.id, queryText: "calça legging suplex feminina", purpose: "tecido_linha", status: "pending" }
      ]
    });
    const staleWhere = evidenceUpdateMany.mock.calls[0][0].where;
    expect(JSON.stringify(staleWhere)).not.toContain(`profile-confirmation:${item.id}`);
    expect(evidenceUpdateMany).toHaveBeenCalledWith({
      where: { itemId: item.id, source: "ml_official" },
      data: { staleAt: expect.any(Date) }
    });
    expect(comparableUpdateMany).toHaveBeenCalledWith({
      where: { itemId: item.id },
      data: {
        included: null,
        inclusionReasons: null,
        exclusionReasons: null,
        comparisonConfidence: null,
        reviewedByEmail: null,
        reviewedAt: null
      }
    });
    const official = evidenceUpsert.mock.calls.find(([call]) => call.create.source === "ml_official_category_validation")?.[0].create;
    expect(JSON.parse(official.rawPayload)).toEqual({
      endpoint: "https://api.mercadolibre.com/categories/MLB456",
      category: {
        id: "MLB456",
        name: "Calças femininas",
        pathFromRoot: [
          { id: "MLB1430", name: "Roupas e Acessórios" },
          { id: "MLB456", name: "Calças femininas" }
        ]
      },
      validatedAt: expect.any(String)
    });
    expect(official.rawPayload).not.toContain("secret_field");
  });

  it("trata retry da mesma correção como idempotente sem rede nem nova invalidação", async () => {
    const rawPayload = JSON.stringify({
      evidenceType: "category_correction",
      itemId: item.id,
      categoryId: "MLB456",
      officialValidationHash: "a".repeat(64),
      reviewedByEmail: admin.email,
      reviewedAt: "2026-08-02T12:00:00.000Z"
    });
    itemFindFirst.mockResolvedValueOnce({ ...item, categoryId: "MLB456", categoryStatus: "confirmed" });
    outerEvidenceFindMany.mockResolvedValueOnce([
      {
        source: "human_correction",
        evidenceKey: `category-correction:${item.id}`,
        rawPayload,
        contentHash: await import("node:crypto").then(({ createHash }) => createHash("sha256").update(rawPayload).digest("hex")),
        staleAt: null
      },
      {
        source: "ml_official_category_validation",
        evidenceKey: "ml:category-validation:MLB456",
        rawPayload: "{}",
        contentHash: "a".repeat(64),
        staleAt: null
      }
    ]);

    const response = await POST(request({ action: "correct", categoryId: "MLB456" }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, idempotent: true, categoryId: "MLB456" });
    expect(fetch).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("descarta validação oficial quando o batch muda para completed antes da tx", async () => {
    batchFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });

    const response = await POST(request({ action: "correct", categoryId: "MLB456" }), context);

    expect(response.status).toBe(409);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(itemUpdateMany).not.toHaveBeenCalled();
    expect(evidenceUpsert).not.toHaveBeenCalled();
    expect(queryDeleteMany).not.toHaveBeenCalled();
  });

  it("não aceita resposta oficial cujo ID não coincide", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: "MLB999", name: "Outra" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }));

    const response = await POST(request({ action: "correct", categoryId: "MLB456" }), context);

    expect(response.status).toBe(422);
    expect(transaction).not.toHaveBeenCalled();
  });
});
