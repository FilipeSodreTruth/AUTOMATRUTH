import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  scopedFindFirst,
  transaction,
  txScopedFindFirst,
  productReviewUpsert,
  itemUpdate,
  evidenceFindFirst,
  evidenceCreate
} = vi.hoisted(() => ({
  scopedFindFirst: vi.fn(),
  transaction: vi.fn(),
  txScopedFindFirst: vi.fn(),
  productReviewUpsert: vi.fn(),
  itemUpdate: vi.fn(),
  evidenceFindFirst: vi.fn(),
  evidenceCreate: vi.fn()
}));

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: scopedFindFirst },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/opportunities/items/[id]/finalist/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const batch = { id: "batch-1", projectId: project.id, userId: admin.id, studyType: "catalog_opportunity" };
const photoEvidenceHash = "a".repeat(64);
const profileConfirmationHash = "b".repeat(64);
const queries = [
  { id: "query-1", queryText: "legging feminina", purpose: "tipo_publico", status: "completed" },
  { id: "query-2", queryText: "legging suplex", purpose: "tecido_linha", status: "completed" },
  { id: "query-3", queryText: "legging academia", purpose: "segmento_diferencial", status: "completed" }
];
const profile = {
  productCode: "SKU-6385",
  brand: "Sango's Fitness",
  brandDemandSelected: false,
  garmentType: "Legging com bolso",
  audience: "Plus Size",
  fabricLine: "Suplex",
  sizes: ["P PLUS", "GG PLUS"],
  colors: ["Preto", "Roxo"],
  features: [{ value: "zero transparência", source: "catalog", confidence: "high" }]
};
function profileConfirmation(confirmedProfile: unknown = profile) {
  return {
    id: "confirmation-1",
    evidenceKey: "profile-confirmation:item-1",
    contentHash: profileConfirmationHash,
    rawPayload: JSON.stringify({
      profile: confirmedProfile,
      queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
      photoEvidenceHash,
      profileContentHash: profileConfirmationHash
    })
  };
}
const conclusionReasons = JSON.stringify({
  policyVersion: "pilot-v1",
  inputs: { approvedComparableCount: 15 },
  rules: ["matrix:pilot_v1"],
  reasons: ["conclusion:strong_demand_with_competitive_space"]
});
const item = {
  id: "item-1",
  batchId: batch.id,
  inputName: "Legging feminina",
  sourceCode: "6385",
  profileJson: JSON.stringify(profile),
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: photoEvidenceHash,
  researchQueries: queries,
  conclusion: "investigate_first",
  conclusionReasons,
  finalistProductReviewId: null,
  evidences: [
    profileConfirmation(),
    {
      id: "photo-1",
      source: "catalog",
      evidenceKey: "catalog-photo:item-1",
      contentHash: photoEvidenceHash,
      rawPayload: null
    }
  ],
  batch: { ...batch, status: "completed" }
};
const validInput = {
  cost: 42.5,
  operationId: "550e8400-e29b-41d4-a716-446655440000",
  minimumPrice: 79.9,
  initialStock: 6,
  weight: 0.45,
  dimensions: { height: 8, width: 18, length: 24 }
};

function context(id = item.id) {
  return { params: Promise.resolve({ id }) };
}

function finalistRequest(body: unknown, contentType = "application/json") {
  return new Request(`http://localhost/api/opportunities/items/${item.id}/finalist`, {
    method: "POST",
    headers: { "content-type": contentType },
    body: JSON.stringify(body)
  });
}

function txClient() {
  return {
    sourcingItem: { findFirst: txScopedFindFirst, updateMany: itemUpdate },
    productReview: { upsert: productReviewUpsert },
    sourcingEvidence: { findFirst: evidenceFindFirst, create: evidenceCreate }
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  scopedFindFirst.mockResolvedValue(item);
  txScopedFindFirst.mockResolvedValue(item);
  productReviewUpsert.mockResolvedValue({ id: "review-1" });
  itemUpdate.mockResolvedValue({ count: 1 });
  evidenceFindFirst.mockResolvedValue(null);
  evidenceCreate.mockResolvedValue({ id: "finalist-audit-1" });
  transaction.mockImplementation(async (operation: (tx: ReturnType<typeof txClient>) => Promise<unknown>) => operation(txClient()));
});

describe("POST /api/opportunities/items/:id/finalist", () => {
  it.each([
    ["custo zero", { ...validInput, cost: 0 }],
    ["custo negativo", { ...validInput, cost: -1 }],
    ["custo texto", { ...validInput, cost: "42" }],
    ["estoque zero", { ...validInput, initialStock: 0 }],
    ["estoque fracionado", { ...validInput, initialStock: 1.5 }],
    ["preco minimo infinito representado", { ...validInput, minimumPrice: "Infinity" }],
    ["peso excessivo", { ...validInput, weight: 1_001 }],
    ["dimensao zero", { ...validInput, dimensions: { height: 0, width: 18, length: 24 } }],
    ["dimensao parcial", { ...validInput, dimensions: { height: 8, width: 18 } }],
    ["campo desconhecido", { ...validInput, approved: true }]
  ])("rejeita %s sem gravar", async (_label, body) => {
    const response = await POST(finalistRequest(body), context());

    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejeita JSON, content type e tamanho invalidos", async () => {
    const invalidJson = new Request("http://localhost/api/opportunities/items/item-1/finalist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{"
    });
    const tooLarge = new Request("http://localhost/api/opportunities/items/item-1/finalist", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "5000" },
      body: JSON.stringify(validInput)
    });

    expect((await POST(invalidJson, context())).status).toBe(400);
    expect((await POST(finalistRequest(validInput, "text/plain"), context())).status).toBe(400);
    expect((await POST(finalistRequest(validInput, "application/jsonp"), context())).status).toBe(400);
    expect((await POST(tooLarge, context())).status).toBe(400);
  });

  it("exige admin, projeto atual, criador e lote catalog_opportunity sem expor IDOR", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await POST(finalistRequest(validInput), context())).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await POST(finalistRequest(validInput), context())).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await POST(finalistRequest(validInput), context())).status).toBe(400);

    scopedFindFirst.mockResolvedValueOnce(null);
    expect((await POST(finalistRequest(validInput), context("item-de-outro-escopo"))).status).toBe(404);
    expect(scopedFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        id: "item-de-outro-escopo",
        batch: { projectId: project.id, userId: admin.id, studyType: "catalog_opportunity" }
      }
    }));
  });

  it("recusa promoção quando o batch ainda não está completed", async () => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      batch: { ...item.batch, status: "review" }
    });

    const response = await POST(finalistRequest({
      ...validInput,
      operationId: "550e8400-e29b-41d4-a716-446655440020"
    }), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
  });

  it("recusa conclusão ou conclusionReasons que não representam uma decisão pilot-v1 atual", async () => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      conclusionReasons: JSON.stringify({
        policyVersion: "pilot-v0",
        inputs: {},
        rules: ["matrix:pilot_v1"],
        reasons: ["conclusion:strong_demand_with_competitive_space"]
      })
    });

    const response = await POST(finalistRequest({
      ...validInput,
      operationId: "550e8400-e29b-41d4-a716-446655440021"
    }), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
  });

  it("promove investigate_first sem motivo manual e grava audit imutável da decisão", async () => {
    const operationId = "550e8400-e29b-41d4-a716-446655440022";

    const response = await POST(finalistRequest({ ...validInput, operationId }), context());

    expect(response.status).toBe(200);
    expect(evidenceCreate).toHaveBeenCalledTimes(1);
    const audit = JSON.parse(evidenceCreate.mock.calls[0][0].data.rawPayload);
    expect(audit).toMatchObject({
      evidenceType: "finalist_promotion",
      operationId,
      itemId: item.id,
      batchId: item.batchId,
      previousConclusion: "investigate_first",
      manualReason: null,
      actor: { id: admin.id, email: admin.email },
      productReviewId: "review-1"
    });
    expect(audit.decisionHash).toMatch(/^[a-f0-9]{64}$/);
    expect(audit.conclusionReasonsHash).toMatch(/^[a-f0-9]{64}$/);
    expect(audit.requestHash).toMatch(/^[a-f0-9]{64}$/);
    expect(audit.promotedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(evidenceCreate.mock.calls[0][0].data).toMatchObject({
      batchId: item.batchId,
      itemId: item.id,
      source: "human_decision",
      evidenceKey: `finalist-promotion:${item.id}:${operationId}`,
      staleAt: null
    });
  });

  it("exige motivo de 10 a 500 caracteres para qualquer conclusão fora de investigate_first", async () => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      conclusion: "small_batch_test",
      conclusionReasons: JSON.stringify({
        policyVersion: "pilot-v1",
        inputs: {},
        rules: ["matrix:pilot_v1"],
        reasons: ["conclusion:small_test_matrix_match"]
      })
    });

    const response = await POST(finalistRequest({
      ...validInput,
      operationId: "550e8400-e29b-41d4-a716-446655440023"
    }), context());

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, code: "manual_reason_required" });
    expect(productReviewUpsert).not.toHaveBeenCalled();
  });

  it("aceita escolha manual motivada e inclui o motivo no audit", async () => {
    const manualItem = {
      ...item,
      conclusion: "small_batch_test",
      conclusionReasons: JSON.stringify({
        policyVersion: "pilot-v1",
        inputs: {},
        rules: ["matrix:pilot_v1"],
        reasons: ["conclusion:small_test_matrix_match"]
      })
    };
    txScopedFindFirst.mockResolvedValueOnce(manualItem);

    const response = await POST(finalistRequest({
      ...validInput,
      operationId: "550e8400-e29b-41d4-a716-446655440024",
      manualReason: "Estoque estratégico para validar procura"
    }), context());

    expect(response.status).toBe(200);
    const audit = JSON.parse(evidenceCreate.mock.calls[0][0].data.rawPayload);
    expect(audit).toMatchObject({
      previousConclusion: "small_batch_test",
      manualReason: "Estoque estratégico para validar procura"
    });
  });

  it("promove uma escolha manual sem fingir aprovacao financeira", async () => {
    const manualItem = {
      ...item,
      conclusion: "request_information",
      conclusionReasons: JSON.stringify({
        policyVersion: "pilot-v1",
        inputs: {},
        rules: ["matrix:pilot_v1"],
        reasons: ["conclusion:interesting_market_with_ambiguous_product_attributes"]
      })
    };
    scopedFindFirst.mockResolvedValueOnce(manualItem);
    txScopedFindFirst.mockResolvedValueOnce(manualItem);

    const response = await POST(finalistRequest({
      ...validInput,
      operationId: "550e8400-e29b-41d4-a716-446655440030",
      manualReason: "Atributos confirmados por revisão humana"
    }), context());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      productReviewId: "review-1",
      pricingUrl: "/precificacao?project=project-1&product=review-1"
    });
    expect(productReviewUpsert).toHaveBeenCalledWith({
      where: { projectId_rowId: { projectId: project.id, rowId: "opportunity-item-1" } },
      create: expect.objectContaining({
        projectId: project.id,
        rowId: "opportunity-item-1",
        originalName: "Legging feminina",
        normalizedName: "legging feminina",
        sku: "SKU-6385",
        brand: "Sango's Fitness",
        productType: "Legging com bolso",
        relationType: "simple",
        cost: 42.5,
        price: 79.9,
        stock: 6,
        status: "pending_review"
      }),
      update: expect.objectContaining({
        projectId: project.id,
        originalName: "Legging feminina",
        cost: 42.5,
        price: 79.9,
        stock: 6,
        status: "pending_review"
      })
    });
    const raw = JSON.parse(productReviewUpsert.mock.calls[0][0].create.rawSpreadsheetData);
    expect(raw).toMatchObject({
      Custo: 42.5,
      "Preço": 79.9,
      Estoque: 6,
      PesoBruto: 0.45,
      Altura: 8,
      Largura: 18,
      Profundidade: 24,
      opportunity: {
        itemId: item.id,
        batchId: batch.id,
        promotedByUserId: admin.id,
        promotedByEmail: admin.email,
        conclusion: "request_information",
        profile
      }
    });
    expect(raw.opportunity.promotedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(itemUpdate).toHaveBeenCalledWith({
      where: {
        id: item.id,
        batchId: batch.id,
        conclusion: "request_information",
        conclusionReasons: manualItem.conclusionReasons,
        profileJson: item.profileJson,
        currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
        batch: { projectId: project.id, userId: admin.id, studyType: "catalog_opportunity", status: "completed" }
      },
      data: { finalistProductReviewId: "review-1" }
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(txScopedFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        evidences: {
          where: {
            batchId: batch.id,
            OR: [
              { source: "catalog", evidenceKey: `catalog-photo:${item.id}` },
              { evidenceKey: `profile-confirmation:${item.id}` }
            ]
          },
          orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
          select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
        }
      })
    }));
  });

  it("rejeita profileJson estruturalmente valido sem evidencia de confirmacao", async () => {
    txScopedFindFirst.mockResolvedValueOnce({ ...item, evidences: [] });

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ["JSON invalido", "{"],
    ["payload nao objeto", "[]"],
    ["perfil stale", JSON.stringify({ profile: { ...profile, audience: "Infantil" } })]
  ])("rejeita evidencia de confirmacao com %s", async (_label, rawPayload) => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      evidences: [{ ...profileConfirmation(), rawPayload }]
    });

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("aceita a evidencia mais recente deterministica quando ela corresponde ao profileJson atual", async () => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      evidences: item.evidences
    });

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(200);
    expect(productReviewUpsert).toHaveBeenCalledTimes(1);
  });

  it("promove perfil confirmado valido sem marca ou tecido inventados", async () => {
    const sparseProfile = { ...profile, brand: null, fabricLine: null };
    const sparseItem = {
      ...item,
      profileJson: JSON.stringify(sparseProfile),
      evidences: [profileConfirmation(sparseProfile), item.evidences[1]]
    };
    scopedFindFirst.mockResolvedValueOnce(sparseItem);
    txScopedFindFirst.mockResolvedValueOnce(sparseItem);

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(200);
    expect(productReviewUpsert.mock.calls[0][0].create).toMatchObject({ brand: null });
    const raw = JSON.parse(productReviewUpsert.mock.calls[0][0].create.rawSpreadsheetData);
    expect(raw).not.toHaveProperty("Marca");
    expect(raw.opportunity.profile).toMatchObject({ brand: null, fabricLine: null });
  });

  it("repetir promocao atualiza o mesmo ProductReview com os valores novos", async () => {
    await POST(finalistRequest(validInput), context());
    await POST(finalistRequest({ ...validInput, cost: 48, initialStock: 9 }), context());

    expect(productReviewUpsert).toHaveBeenCalledTimes(2);
    expect(productReviewUpsert.mock.calls.map(([args]) => args.where)).toEqual([
      { projectId_rowId: { projectId: project.id, rowId: "opportunity-item-1" } },
      { projectId_rowId: { projectId: project.id, rowId: "opportunity-item-1" } }
    ]);
    expect(productReviewUpsert.mock.calls[1][0].update).toMatchObject({ cost: 48, stock: 9 });
    expect(itemUpdate.mock.calls[1][0].data).toEqual({ finalistProductReviewId: "review-1" });
  });

  it("mantem uma unica linha persistida em promocoes concorrentes", async () => {
    let committed = {
      products: new Map<string, { id: string; cost: number }>(),
      finalistProductReviewId: null as string | null
    };
    transaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => {
      const products = new Map(committed.products);
      let finalistProductReviewId = committed.finalistProductReviewId;
      const result = await operation({
        sourcingItem: {
          findFirst: txScopedFindFirst,
          updateMany: vi.fn(async (args) => {
            finalistProductReviewId = args.data.finalistProductReviewId;
            return { count: 1 };
          })
        },
        productReview: {
          upsert: vi.fn(async (args) => {
            const key = `${args.where.projectId_rowId.projectId}:${args.where.projectId_rowId.rowId}`;
            const previous = products.get(key);
            const saved = { id: previous?.id ?? "review-persisted-1", cost: args.update.cost };
            products.set(key, saved);
            return saved;
          })
        },
        sourcingEvidence: { findFirst: evidenceFindFirst, create: evidenceCreate }
      });
      committed = { products, finalistProductReviewId };
      return result;
    });

    await Promise.all([
      POST(finalistRequest(validInput), context()),
      POST(finalistRequest({ ...validInput, cost: 49 }), context())
    ]);

    expect(committed.products.size).toBe(1);
    expect(committed.finalistProductReviewId).toBe("review-persisted-1");
  });

  it("repete conflito serializavel e nao cria vinculo fora da transacao", async () => {
    transaction
      .mockRejectedValueOnce(Object.assign(new Error("write conflict"), { code: "P2034" }))
      .mockImplementationOnce(async (operation: (tx: ReturnType<typeof txClient>) => Promise<unknown>) => operation(txClient()));

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(itemUpdate).toHaveBeenCalledTimes(1);
  });

  it("repetir a mesma operationId retorna o audit original sem regravar produto, vinculo ou evidencia", async () => {
    const operationId = "550e8400-e29b-41d4-a716-446655440040";
    const first = await POST(finalistRequest({ ...validInput, operationId }), context());
    const persisted = evidenceCreate.mock.calls[0][0].data;
    evidenceFindFirst.mockResolvedValueOnce({
      rawPayload: persisted.rawPayload,
      contentHash: persisted.contentHash
    });

    const replay = await POST(finalistRequest({ ...validInput, operationId }), context());
    evidenceFindFirst.mockResolvedValueOnce({
      rawPayload: persisted.rawPayload,
      contentHash: persisted.contentHash
    });
    const conflictingReplay = await POST(finalistRequest({ ...validInput, operationId, cost: 99 }), context());

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ ok: true, productReviewId: "review-1", idempotent: true });
    expect(conflictingReplay.status).toBe(409);
    expect(await conflictingReplay.json()).toMatchObject({ ok: false, code: "operation_conflict" });
    expect(productReviewUpsert).toHaveBeenCalledTimes(1);
    expect(itemUpdate).toHaveBeenCalledTimes(1);
    expect(evidenceCreate).toHaveBeenCalledTimes(1);
  });

  it.each(["P2034", "P2002"])("após conflito %s da mesma operação, lê o audit vencedor e não duplica a promoção", async (errorCode) => {
    const operationId = "550e8400-e29b-41d4-a716-446655440041";
    const rawPayload = JSON.stringify({
      evidenceType: "finalist_promotion",
      operationId,
      itemId: item.id,
      batchId: item.batchId,
      productReviewId: "review-winner",
      decisionHash: "d".repeat(64),
      requestHash: createHash("sha256").update(JSON.stringify({
        cost: validInput.cost,
        minimumPrice: validInput.minimumPrice,
        initialStock: validInput.initialStock,
        weight: validInput.weight,
        dimensions: validInput.dimensions,
        manualReason: null
      })).digest("hex")
    });
    transaction.mockRejectedValueOnce(Object.assign(new Error("write conflict"), { code: errorCode }));
    evidenceFindFirst.mockResolvedValueOnce({
      rawPayload,
      contentHash: createHash("sha256").update(rawPayload).digest("hex")
    });

    const response = await POST(finalistRequest({ ...validInput, operationId }), context());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, productReviewId: "review-winner", idempotent: true });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(evidenceCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["curto", "motivo 9"],
    ["longo", "x".repeat(501)],
    ["com controle", "motivo valido\u0000"]
  ])("recusa motivo manual %s fora do limite auditável", async (_label, manualReason) => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      conclusion: "small_batch_test",
      conclusionReasons: JSON.stringify({
        policyVersion: "pilot-v1",
        inputs: {},
        rules: ["matrix:pilot_v1"],
        reasons: ["conclusion:small_test_matrix_match"]
      })
    });

    const response = await POST(finalistRequest({ ...validInput, manualReason }), context());

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "manual_reason_required" });
    expect(productReviewUpsert).not.toHaveBeenCalled();
  });

  it.each([
    ["foto não confirmada", { photoStatus: "pending" }],
    ["hash visual mudou", { currentPhotoEvidenceHash: "c".repeat(64) }],
    ["consulta ainda pendente", { researchQueries: queries.map((query, index) => index === 0 ? { ...query, status: "pending" } : query) }],
    ["hash da confirmação não confere", {
      evidences: item.evidences.map((evidence) => evidence.evidenceKey.startsWith("profile-confirmation:")
        ? { ...evidence, contentHash: "c".repeat(64) }
        : evidence)
    }]
  ])("recusa promoção quando a prova atual do perfil tem %s", async (_label, patch) => {
    txScopedFindFirst.mockResolvedValueOnce({ ...item, ...patch });

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(evidenceCreate).not.toHaveBeenCalled();
  });

  it("rejeita mudanca de escopo detectada dentro da transacao", async () => {
    txScopedFindFirst.mockResolvedValueOnce(null);

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("rejeita evidencia antiga se o item mudou de batch antes da transacao", async () => {
    txScopedFindFirst.mockResolvedValueOnce({
      ...item,
      batchId: "batch-2",
      batch: { ...batch, id: "batch-2" },
      evidences: [profileConfirmation()]
    });

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(409);
    expect(productReviewUpsert).not.toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("nao retorna sucesso quando a transacao falha", async () => {
    transaction.mockRejectedValue(new Error("database unavailable"));

    const response = await POST(finalistRequest(validInput), context());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: "Falha ao promover o finalista." });
  });

  it("reverte produto criado quando o vinculo falha e o retry nao deixa orfao", async () => {
    let failLink = true;
    let committed = {
      products: new Map<string, { id: string; cost: number }>(),
      finalistProductReviewId: null as string | null
    };
    transaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => {
      const products = new Map(committed.products);
      let finalistProductReviewId = committed.finalistProductReviewId;
      const tx = {
        sourcingItem: {
          findFirst: txScopedFindFirst,
          updateMany: vi.fn(async (args) => {
            if (failLink) throw new Error("link failed");
            finalistProductReviewId = args.data.finalistProductReviewId;
            return { count: 1 };
          })
        },
        productReview: {
          upsert: vi.fn(async (args) => {
            const key = `${args.where.projectId_rowId.projectId}:${args.where.projectId_rowId.rowId}`;
            const saved = { id: products.get(key)?.id ?? "review-persisted-1", cost: args.update.cost };
            products.set(key, saved);
            return saved;
          })
        },
        sourcingEvidence: { findFirst: evidenceFindFirst, create: evidenceCreate }
      };
      const result = await operation(tx);
      committed = { products, finalistProductReviewId };
      return result;
    });

    expect((await POST(finalistRequest(validInput), context())).status).toBe(500);
    expect(committed.products.size).toBe(0);
    expect(committed.finalistProductReviewId).toBeNull();

    failLink = false;
    expect((await POST(finalistRequest({ ...validInput, cost: 51 }), context())).status).toBe(200);
    expect(committed.products.size).toBe(1);
    expect([...committed.products.values()][0]).toEqual({ id: "review-persisted-1", cost: 51 });
    expect(committed.finalistProductReviewId).toBe("review-persisted-1");
  });
});
