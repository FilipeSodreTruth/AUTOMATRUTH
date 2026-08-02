import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  scopedFindFirst,
  transaction,
  txScopedFindFirst,
  productReviewUpsert,
  itemUpdate
} = vi.hoisted(() => ({
  scopedFindFirst: vi.fn(),
  transaction: vi.fn(),
  txScopedFindFirst: vi.fn(),
  productReviewUpsert: vi.fn(),
  itemUpdate: vi.fn()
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
    rawPayload: JSON.stringify({ profile: confirmedProfile })
  };
}
const item = {
  id: "item-1",
  batchId: batch.id,
  inputName: "Legging feminina",
  sourceCode: "6385",
  profileJson: JSON.stringify(profile),
  conclusion: "investigate_first",
  finalistProductReviewId: null,
  evidences: [profileConfirmation()],
  batch
};
const validInput = {
  cost: 42.5,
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
    productReview: { upsert: productReviewUpsert }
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

  it("promove uma escolha manual sem fingir aprovacao financeira", async () => {
    scopedFindFirst.mockResolvedValueOnce({ ...item, conclusion: "request_information" });
    txScopedFindFirst.mockResolvedValueOnce({ ...item, conclusion: "request_information" });

    const response = await POST(finalistRequest(validInput), context());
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
        batch: { projectId: project.id, userId: admin.id, studyType: "catalog_opportunity" }
      },
      data: { finalistProductReviewId: "review-1" }
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(txScopedFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        evidences: {
          where: {
            batchId: batch.id,
            evidenceKey: `profile-confirmation:${item.id}`
          },
          orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { id: true, evidenceKey: true, rawPayload: true }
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
      evidences: [profileConfirmation()]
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
      evidences: [profileConfirmation(sparseProfile)]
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
        }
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
        }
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
