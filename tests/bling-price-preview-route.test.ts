import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  batchCreate,
  ensureProjectAccess,
  configFindUnique,
  findBlingProductStore,
  getSessionUser,
  loadApprovalState,
  productFindMany,
  productFindUnique,
  projectFindUnique,
  transaction,
  txApprovalFindMany,
  txConfigFindUnique,
  txProductFindMany,
  txProductFindUnique
} = vi.hoisted(() => ({
  batchCreate: vi.fn(),
  ensureProjectAccess: vi.fn(),
  configFindUnique: vi.fn(),
  findBlingProductStore: vi.fn(),
  getSessionUser: vi.fn(),
  loadApprovalState: vi.fn(),
  productFindMany: vi.fn(),
  productFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  transaction: vi.fn(),
  txApprovalFindMany: vi.fn(),
  txConfigFindUnique: vi.fn(),
  txProductFindMany: vi.fn(),
  txProductFindUnique: vi.fn()
}));

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/marketplace-pricing", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/marketplace-pricing")>();
  return {
    ...original,
    loadApprovalState
  };
});
vi.mock("@/lib/bling-product-stores", () => ({
  findBlingProductStore
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    productReview: {
      findUnique: productFindUnique,
      findMany: productFindMany
    },
    blingPricePushBatch: { create: batchCreate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/projects/[id]/bling-prices/preview/route";
import {
  BlingPricePreviewError,
  createBlingPricePreview
} from "@/lib/bling-price-publish";

const now = new Date("2026-07-27T15:00:00.000Z");
const snapshotUpdatedAt = new Date("2026-07-27T14:55:00.000Z");
const user = {
  id: "user-1",
  email: "user@example.com",
  role: "operador"
};
const project = {
  id: "project-1",
  ownerId: "user-1",
  erp: "bling"
};
const parent = {
  id: "parent-1",
  projectId: "project-1",
  sku: "PAI-1",
  blingProductId: "100",
  relationType: null,
  parentSku: null,
  cost: 50,
  updatedAt: snapshotUpdatedAt
};
const variations = [
  {
    id: "variation-1",
    projectId: "project-1",
    sku: "VAR-1",
    blingProductId: "101",
    relationType: "variation",
    parentSku: "PAI-1",
    cost: 51,
    updatedAt: snapshotUpdatedAt
  },
  {
    id: "variation-2",
    projectId: "project-1",
    sku: "VAR-2",
    blingProductId: "102",
    relationType: "variation",
    parentSku: "PAI-1",
    cost: 52,
    updatedAt: snapshotUpdatedAt
  }
];

const marketplaceConfig = {
  id: "config-1",
  projectId: "project-1",
  marketplace: "shopee",
  blingStoreId: "22",
  blingStoreName: "Shopee",
  updatedAt: snapshotUpdatedAt
};

function approvedState(
  patch: Record<string, unknown> = {}
) {
  return {
    status: "approved",
    approval: {
      id: "approval-1",
      projectId: "project-1",
      marketplace: "shopee",
      productReviewId: "parent-1",
      approvedPriceCents: 9_490,
      approvedAt: snapshotUpdatedAt, clientDecisions: [],
      pricingProductResultId: "result-1",
      pricingListingScenarioId: null,
      inputHash: "valid-hash",
      status: "approved",
      updatedAt: snapshotUpdatedAt,
      ...patch
    }
  };
}

function binding(
  productId: number,
  patch: Record<string, unknown> = {}
) {
  return {
    status: "found",
    binding: {
      id: `binding-${productId}`,
      codigo: `SKU-${productId}`,
      preco: 89.9,
      precoPromocional: 79.9,
      produto: { id: productId },
      loja: { id: 22 },
      ...patch
    }
  };
}

function previewInput(
  patch: Partial<Parameters<typeof createBlingPricePreview>[0]> = {}
) {
  return {
    projectId: "project-1",
    marketplace: "shopee" as const,
    approvalIds: ["approval-1"],
    requestedById: "user-1",
    ...patch
  };
}

function postRequest(body: unknown) {
  return new Request(
    "http://localhost/api/projects/project-1/bling-prices/preview",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }
  );
}

const routeContext = {
  params: Promise.resolve({ id: "project-1" })
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  batchCreate.mockReset();
  ensureProjectAccess.mockReset();
  configFindUnique.mockReset();
  findBlingProductStore.mockReset();
  getSessionUser.mockReset();
  loadApprovalState.mockReset();
  productFindMany.mockReset();
  productFindUnique.mockReset();
  projectFindUnique.mockReset();
  transaction.mockReset();
  txApprovalFindMany.mockReset();
  txConfigFindUnique.mockReset();
  txProductFindMany.mockReset();
  txProductFindUnique.mockReset();

  getSessionUser.mockResolvedValue(user);
  ensureProjectAccess.mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  configFindUnique.mockResolvedValue(marketplaceConfig);
  loadApprovalState.mockResolvedValue(approvedState());
  productFindUnique.mockResolvedValue(parent);
  productFindMany.mockResolvedValue(variations);
  findBlingProductStore.mockImplementation(
    async (_projectId: string, productId: number) => binding(productId)
  );
  batchCreate.mockImplementation(
    async ({ data }: { data: Record<string, any> }) => ({
      id: "batch-1",
      expiresAt: data.expiresAt,
      items: data.items.create
    })
  );
  txConfigFindUnique.mockResolvedValue(marketplaceConfig);
  txApprovalFindMany.mockResolvedValue([approvedState().approval]);
  txProductFindUnique.mockResolvedValue(parent);
  txProductFindMany.mockResolvedValue(variations);
  transaction.mockImplementation(
    async (
      callback: (tx: Record<string, any>) => Promise<unknown>
    ) => callback({
      projectMarketplaceConfig: { findUnique: txConfigFindUnique },
      marketplacePriceApproval: { findMany: txApprovalFindMany },
      productReview: {
        findUnique: txProductFindUnique,
        findMany: txProductFindMany
      },
      blingPricePushBatch: { create: batchCreate }
    })
  );
});

describe("createBlingPricePreview", () => {
  it("sinaliza o ajuste do cliente no pai e nas variações antes de confirmar", async () => {
    txApprovalFindMany.mockResolvedValue([approvedState({ clientDecisions: [
      { decision: "changes", createdAt: now, comment: "Rever", priceCents: 9490 }
    ] }).approval]);
    const result = await createBlingPricePreview(previewInput());
    expect(result.items.map(i => i.status)).toEqual(["error", "error", "error"]);
    expect(result.items[0].message).toMatch(/cliente pediu ajuste/i);
  });

  it("persiste pai e duas variacoes com o mesmo preco aprovado e validade exata", async () => {
    const preview = await createBlingPricePreview(previewInput());
    expect(preview.items[0]).toMatchObject({ listingCode: "SKU-100" });

    expect(findBlingProductStore.mock.calls).toEqual([
      ["project-1", 100, 22],
      ["project-1", 101, 22],
      ["project-1", 102, 22]
    ]);
    expect(batchCreate).toHaveBeenCalledOnce();
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
    const create = batchCreate.mock.calls[0][0];
    expect(create.data).toMatchObject({
      projectId: "project-1",
      marketplace: "shopee",
      blingStoreId: "22",
      blingStoreName: "Shopee",
      requestedById: "user-1",
      status: "preview",
      totalItems: 3,
      readyItems: 3,
      successItems: 0,
      failedItems: 0,
      previewedAt: now,
      expiresAt: new Date("2026-07-27T15:10:00.000Z")
    });
    expect(create.data.items.create).toEqual([
      expect.objectContaining({
        parentProductReviewId: "parent-1",
        productReviewId: "parent-1",
        blingProductId: "100",
        blingProductStoreId: "binding-100",
        oldPriceCents: 8_990,
        oldPromotionalPriceCents: 7_990,
        newPriceCents: 9_490,
        newPromotionalPriceCents: 0,
        status: "ready"
      }),
      expect.objectContaining({
        parentProductReviewId: "parent-1",
        productReviewId: "variation-1",
        newPriceCents: 9_490,
        newPromotionalPriceCents: 0,
        status: "ready"
      }),
      expect.objectContaining({
        parentProductReviewId: "parent-1",
        productReviewId: "variation-2",
        newPriceCents: 9_490,
        newPromotionalPriceCents: 0,
        status: "ready"
      })
    ]);
    expect(preview).toEqual({
      batchId: "batch-1",
      expiresAt: "2026-07-27T15:10:00.000Z",
      items: [
        expect.objectContaining({
          parentProductReviewId: "parent-1",
          productReviewId: "parent-1",
          sku: "PAI-1",
          newPriceCents: 9_490,
          status: "ready"
        }),
        expect.objectContaining({
          parentProductReviewId: "parent-1",
          productReviewId: "variation-1",
          sku: "VAR-1",
          newPriceCents: 9_490,
          status: "ready"
        }),
        expect.objectContaining({
          parentProductReviewId: "parent-1",
          productReviewId: "variation-2",
          sku: "VAR-2",
          newPriceCents: 9_490,
          status: "ready"
        })
      ]
    });
  });

  it("deduplica approvalIds preservando a primeira ocorrencia", async () => {
    const preview = await createBlingPricePreview(previewInput({
      approvalIds: ["approval-1", "approval-1"]
    }));

    expect(loadApprovalState).toHaveBeenCalledTimes(1);
    expect(loadApprovalState).toHaveBeenCalledWith("approval-1");
    expect(findBlingProductStore).toHaveBeenCalledTimes(3);
    expect(preview.items).toHaveLength(3);
    expect(preview.items.map((item) => item.productReviewId)).toEqual([
      "parent-1",
      "variation-1",
      "variation-2"
    ]);
    expect(batchCreate.mock.calls[0][0].data.totalItems).toBe(3);
  });

  it("mantem missing_link individual sem impedir os itens validos", async () => {
    findBlingProductStore
      .mockResolvedValueOnce(binding(100))
      .mockResolvedValueOnce({ status: "missing" })
      .mockResolvedValueOnce(binding(102));

    const preview = await createBlingPricePreview(previewInput());

    expect(preview.items.map((item) => item.status)).toEqual([
      "ready",
      "missing_link",
      "ready"
    ]);
    expect(preview.items[1]).toMatchObject({
      productReviewId: "variation-1",
      oldPriceCents: null,
      oldPromotionalPriceCents: null,
      newPriceCents: 9_490,
      newPromotionalPriceCents: 0,
      message: "Vínculo produto-loja não encontrado no Bling."
    });
    expect(batchCreate.mock.calls[0][0].data).toMatchObject({
      totalItems: 3,
      readyItems: 2
    });
  });

  it("nao consulta o Bling para produto sem ID e registra missing_product_id", async () => {
    const variationsWithMissingId = [
      variations[0],
      { ...variations[1], blingProductId: null }
    ];
    productFindMany.mockResolvedValue(variationsWithMissingId);
    txProductFindMany.mockResolvedValue(variationsWithMissingId);

    const preview = await createBlingPricePreview(previewInput());

    expect(findBlingProductStore).toHaveBeenCalledTimes(2);
    expect(preview.items[2]).toMatchObject({
      productReviewId: "variation-2",
      status: "missing_product_id",
      message: "Produto sem ID do Bling."
    });
  });

  it("separa already_updated e error sem fazer PUT", async () => {
    findBlingProductStore
      .mockResolvedValueOnce(binding(100, {
        preco: 94.9,
        precoPromocional: 0
      }))
      .mockResolvedValueOnce({
        status: "ambiguous",
        ids: ["binding-a", "binding-b"]
      })
      .mockRejectedValueOnce(new Error("Bling indisponível"));

    const preview = await createBlingPricePreview(previewInput());

    expect(preview.items).toEqual([
      expect.objectContaining({
        status: "already_updated",
        oldPriceCents: 9_490,
        oldPromotionalPriceCents: 0
      }),
      expect.objectContaining({
        status: "error",
        message: "Mais de um vínculo produto-loja encontrado no Bling."
      }),
      expect.objectContaining({
        status: "error",
        message: "Bling indisponível"
      })
    ]);
  });

  it.each([
    [
      "aprovacao de outro projeto",
      () => loadApprovalState.mockResolvedValue(
        approvedState({ projectId: "project-2" })
      )
    ],
    [
      "aprovacao de outro canal",
      () => loadApprovalState.mockResolvedValue(
        approvedState({ marketplace: "mercado_livre" })
      )
    ],
    [
      "aprovacao stale",
      () => loadApprovalState.mockResolvedValue({
        status: "stale",
        reason: "Os dados usados na aprovação mudaram."
      })
    ],
    [
      "aprovacao revogada ou ausente",
      () => loadApprovalState.mockResolvedValue({ status: "missing" })
    ],
    [
      "loja nao configurada",
      () => configFindUnique.mockResolvedValue(null)
    ],
    [
      "projeto nao Bling",
      () => projectFindUnique.mockResolvedValue({ ...project, erp: "olist" })
    ],
    [
      "preco zero",
      () => loadApprovalState.mockResolvedValue(
        approvedState({ approvedPriceCents: 0 })
      )
    ],
    [
      "preco acima do limite",
      () => loadApprovalState.mockResolvedValue(
        approvedState({ approvedPriceCents: 100_000_001 })
      )
    ]
  ])("bloqueia sem persistir: %s", async (_name, arrange) => {
    arrange();

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toBeInstanceOf(BlingPricePreviewError);
    expect(batchCreate).not.toHaveBeenCalled();
    expect(findBlingProductStore).not.toHaveBeenCalled();
  });

  it("bloqueia lista vazia sem carregar aprovacoes ou persistir", async () => {
    await expect(
      createBlingPricePreview(previewInput({ approvalIds: [] }))
    ).rejects.toMatchObject({ status: 400 });
    expect(loadApprovalState).not.toHaveBeenCalled();
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("erro ao revalidar qualquer aprovacao bloqueia o lote inteiro sem persistir", async () => {
    loadApprovalState.mockRejectedValue(
      new Error("Não foi possível recalcular a cotação.")
    );

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toThrow("Não foi possível recalcular a cotação.");
    expect(productFindUnique).not.toHaveBeenCalled();
    expect(findBlingProductStore).not.toHaveBeenCalled();
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("aborta sem criar lote quando a aprovacao e revogada depois das consultas Bling", async () => {
    txApprovalFindMany.mockResolvedValue([
      { ...approvedState().approval, status: "revoked" }
    ]);

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toMatchObject({
      status: 409,
      message: "Os dados mudaram durante a prévia. Refaça a prévia."
    });
    expect(findBlingProductStore).toHaveBeenCalledTimes(3);
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("aborta sem criar lote quando a configuracao da loja muda depois das consultas Bling", async () => {
    txConfigFindUnique.mockResolvedValue({
      ...marketplaceConfig,
      blingStoreId: "23",
      updatedAt: new Date("2026-07-27T14:59:00.000Z")
    });

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toMatchObject({ status: 409 });
    expect(findBlingProductStore).toHaveBeenCalledTimes(3);
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("aborta sem criar lote quando uma variacao e adicionada depois das consultas Bling", async () => {
    txProductFindMany.mockResolvedValue([
      ...variations,
      {
        id: "variation-3",
        projectId: "project-1",
        sku: "VAR-3",
        blingProductId: "103",
        relationType: "variation",
        parentSku: "PAI-1",
        cost: 53,
        updatedAt: new Date("2026-07-27T14:59:00.000Z")
      }
    ]);

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toMatchObject({ status: 409 });
    expect(findBlingProductStore).toHaveBeenCalledTimes(3);
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("traduz conflito serializavel do Prisma para refazer a previa", async () => {
    transaction.mockRejectedValue({
      code: "P2034",
      message: "Transaction failed due to a write conflict"
    });

    await expect(
      createBlingPricePreview(previewInput())
    ).rejects.toMatchObject({
      status: 409,
      message: "Os dados mudaram durante a prévia. Refaça a prévia."
    });
  });
});

describe("POST /api/projects/[id]/bling-prices/preview", () => {
  it("exige sessao e acesso ao projeto", async () => {
    getSessionUser.mockResolvedValueOnce(null);
    const unauthenticated = await POST(
      postRequest({ marketplace: "shopee", approvalIds: ["approval-1"] }),
      routeContext
    );
    expect(unauthenticated.status).toBe(401);

    ensureProjectAccess.mockResolvedValueOnce(false);
    const forbidden = await POST(
      postRequest({ marketplace: "shopee", approvalIds: ["approval-1"] }),
      routeContext
    );
    expect(forbidden.status).toBe(403);
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("aceita somente marketplace e approvalIds validos no contrato da rota", async () => {
    const invalid = await POST(
      postRequest({
        marketplace: "amazon",
        approvalIds: [],
        approvedPriceCents: 1,
        blingStoreId: "fraude"
      }),
      routeContext
    );

    expect(invalid.status).toBe(400);
    expect(loadApprovalState).not.toHaveBeenCalled();
  });

  it("traduz revalidacao stale para 422 sem responder 500", async () => {
    loadApprovalState.mockResolvedValue({
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    });

    const response = await POST(
      postRequest({
        marketplace: "shopee",
        approvalIds: ["approval-1"]
      }),
      routeContext
    );

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Os dados usados na aprovação mudaram."
    });
    expect(batchCreate).not.toHaveBeenCalled();
  });

  it("resolve loja e preco no servidor e devolve a previa persistida", async () => {
    const response = await POST(
      postRequest({
        marketplace: "shopee",
        approvalIds: ["approval-1"],
        approvedPriceCents: 1,
        blingStoreId: "fraude"
      }),
      routeContext
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      preview: expect.objectContaining({
        batchId: "batch-1",
        expiresAt: "2026-07-27T15:10:00.000Z",
        items: expect.arrayContaining([
          expect.objectContaining({
            newPriceCents: 9_490,
            status: "ready"
          })
        ])
      })
    });
    expect(batchCreate.mock.calls[0][0].data).toMatchObject({
      blingStoreId: "22"
    });
  });

  it("aceita marketplace tiktok e devolve a previa persistida", async () => {
    loadApprovalState.mockResolvedValue(
      approvedState({ marketplace: "tiktok" })
    );
    configFindUnique.mockResolvedValue({
      ...marketplaceConfig,
      marketplace: "tiktok"
    });
    txConfigFindUnique.mockResolvedValue({
      ...marketplaceConfig,
      marketplace: "tiktok"
    });
    txApprovalFindMany.mockResolvedValue([
      approvedState({ marketplace: "tiktok" }).approval
    ]);

    const response = await POST(
      postRequest({
        marketplace: "tiktok",
        approvalIds: ["approval-1"]
      }),
      routeContext
    );

    expect(response.status).toBe(200);
    expect(loadApprovalState).toHaveBeenCalledWith("approval-1");
    expect(batchCreate.mock.calls[0][0].data).toMatchObject({
      marketplace: "tiktok",
      blingStoreId: "22"
    });
  });
});
