import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  approvalFindUnique,
  openPlan,
  batchFindUnique,
  batchUpdate,
  batchUpdateMany,
  ensureProjectAccess,
  configFindUnique,
  findBlingProductStore,
  getSessionUser,
  itemUpdate,
  loadApprovalState,
  projectFindUnique,
  transaction,
  updateBlingProductStorePrice,
  MockBlingExternalError
} = vi.hoisted(() => ({
  approvalFindUnique: vi.fn(),
  openPlan: vi.fn(),
  batchFindUnique: vi.fn(),
  batchUpdate: vi.fn(),
  batchUpdateMany: vi.fn(),
  ensureProjectAccess: vi.fn(),
  configFindUnique: vi.fn(),
  findBlingProductStore: vi.fn(),
  getSessionUser: vi.fn(),
  itemUpdate: vi.fn(),
  loadApprovalState: vi.fn(),
  projectFindUnique: vi.fn(),
  transaction: vi.fn(),
  updateBlingProductStorePrice: vi.fn(),
  MockBlingExternalError: class BlingExternalError extends Error {
    readonly status: number | null;
    readonly operation: string;
    readonly retryable: boolean;
    readonly globalUnavailable: boolean;

    constructor(input: {
      message: string;
      status: number | null;
      operation: string;
      retryable: boolean;
      globalUnavailable: boolean;
    }) {
      super(input.message);
      this.name = "BlingExternalError";
      this.status = input.status;
      this.operation = input.operation;
      this.retryable = input.retryable;
      this.globalUnavailable = input.globalUnavailable;
    }
  }
}));

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/marketplace-pricing", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/marketplace-pricing")>();
  return { ...original, loadApprovalState };
});
vi.mock("@/lib/bling-product-stores", () => ({
  BlingExternalError: MockBlingExternalError,
  findBlingProductStore,
  updateBlingProductStorePrice
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    marketplacePriceApproval: { findUnique: approvalFindUnique },
    blingPricePlan: { findFirst: openPlan },
    blingPricePushBatch: {
      findUnique: batchFindUnique,
      updateMany: batchUpdateMany,
      update: batchUpdate
    },
    blingPricePushItem: { update: itemUpdate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/projects/[id]/bling-prices/push/route";
import {
  BlingPricePushError,
  executeBlingPricePush
} from "@/lib/bling-price-publish";

const now = new Date("2026-07-27T16:00:00.000Z");
const previewedAt = new Date("2026-07-27T15:55:00.000Z");
const expiresAt = new Date("2026-07-27T16:05:00.000Z");
const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1" };

function pushItem(
  id: string,
  productId: number,
  patch: Record<string, unknown> = {}
) {
  return {
    id,
    batchId: "batch-1",
    parentProductReviewId: "parent-1",
    productReviewId: id === "item-1" ? "parent-1" : `variation-${id}`,
    blingProductId: String(productId),
    blingProductStoreId: `binding-${productId}`,
    oldPriceCents: 8_990,
    oldPromotionalPriceCents: 7_990,
    newPriceCents: 9_490,
    newPromotionalPriceCents: 0,
    status: "ready",
    errorMessage: null,
    ...patch
  };
}

function batch(patch: Record<string, unknown> = {}) {
  return {
    id: "batch-1",
    projectId: "project-1",
    marketplace: "shopee",
    blingStoreId: "22",
    blingStoreName: "Shopee",
    requestedById: "user-1",
    status: "preview",
    previewedAt,
    expiresAt,
    attemptedAt: null,
    updatedAt: previewedAt,
    items: [
      pushItem("item-1", 100),
      pushItem("item-2", 101),
      pushItem("item-3", 102)
    ],
    ...patch
  };
}

function binding(productId: number, patch: Record<string, unknown> = {}) {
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

function approvedState(patch: Record<string, unknown> = {}) {
  return {
    status: "approved",
    approval: {
      id: "approval-1",
      projectId: "project-1",
      productReviewId: "parent-1",
      marketplace: "shopee",
      approvedPriceCents: 9_490,
      status: "approved",
      ...patch
    }
  };
}

function executeInput(patch: Record<string, unknown> = {}) {
  return {
    projectId: "project-1",
    batchId: "batch-1",
    requestedById: "user-1",
    ...patch
  };
}

function postRequest(body: unknown) {
  return new Request(
    "http://localhost/api/projects/project-1/bling-prices/push",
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
  openPlan.mockReset().mockResolvedValue(null);
  for (const mock of [
    approvalFindUnique,
    batchFindUnique,
    batchUpdate,
    batchUpdateMany,
    ensureProjectAccess,
    configFindUnique,
    findBlingProductStore,
    getSessionUser,
    itemUpdate,
    loadApprovalState,
    projectFindUnique,
    transaction,
    updateBlingProductStorePrice
  ]) {
    mock.mockReset();
  }

  getSessionUser.mockResolvedValue(user);
  ensureProjectAccess.mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  batchFindUnique.mockResolvedValue(batch());
  configFindUnique.mockResolvedValue({
    id: "config-1",
    projectId: "project-1",
    marketplace: "shopee",
    blingStoreId: "22",
    blingStoreName: "Shopee",
    updatedAt: previewedAt
  });
  batchUpdateMany.mockResolvedValue({ count: 1 });
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    projectMarketplaceConfig: { findUnique: configFindUnique },
    blingPricePushBatch: { updateMany: batchUpdateMany },
    blingPricePushItem: { update: itemUpdate }
  }));
  approvalFindUnique.mockResolvedValue({
    approvedAt: new Date(0), updatedAt: new Date(0), clientDecisions: [],
    id: "approval-1",
    projectId: "project-1",
    productReviewId: "parent-1",
    marketplace: "shopee"
  });
  loadApprovalState.mockResolvedValue(approvedState());
  findBlingProductStore.mockImplementation(
    async (_projectId: string, productId: number) => binding(productId)
  );
  updateBlingProductStorePrice.mockImplementation(
    async ({ binding: current, approvedPriceCents }: any) => ({
      bindingId: current.id,
      priceCents: approvedPriceCents,
      promotionalPriceCents: 0
    })
  );
  itemUpdate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => data
  );
  batchUpdate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => data
  );
});

describe("executeBlingPricePush", () => {
  it("coordena CAS e recheck em Serializable e só inicia rede após o commit", async () => {
    let transactionOpen = false;
    let externalDuringTransaction: boolean | null = null;
    transaction.mockImplementationOnce(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>,
      options: unknown
    ) => {
      expect(options).toEqual({ isolationLevel: "Serializable" });
      transactionOpen = true;
      try {
        return await callback({
          projectMarketplaceConfig: { findUnique: configFindUnique },
          blingPricePushBatch: { updateMany: batchUpdateMany }
        });
      } finally {
        transactionOpen = false;
      }
    });
    findBlingProductStore.mockImplementation(async (
      _projectId: string,
      productId: number
    ) => {
      externalDuringTransaction = transactionOpen;
      return binding(productId);
    });

    await executeBlingPricePush(executeInput());

    expect(transaction).toHaveBeenCalledTimes(4);
    expect(transaction.mock.calls.every((call) =>
      call[1]?.isolationLevel === "Serializable"
    )).toBe(true);
    expect(externalDuringTransaction).toBe(false);
  });

  it("mapeia colisão serializável do lock do batch para 409 sem rede", async () => {
    transaction.mockRejectedValueOnce({ code: "P2034" });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(findBlingProductStore).not.toHaveBeenCalled();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });
  it.each([
    ["outro projeto", { projectId: "project-2" }],
    ["lote expirado", { expiresAt: new Date("2026-07-27T15:59:59Z") }],
    ["lote em processamento", { status: "processing", updatedAt: now }],
    ["lote concluido", { status: "success" }]
  ])("rejeita %s sem iniciar qualquer item", async (_name, patch) => {
    batchFindUnique.mockResolvedValue(batch(patch));

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      name: "BlingPricePushError",
      status: 409
    });
    expect(batchUpdateMany).not.toHaveBeenCalled();
    expect(findBlingProductStore).not.toHaveBeenCalled();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("retoma lease stale com GET primeiro e não duplica PUT já aplicado", async () => {
    const staleAt = new Date(now.getTime() - 10 * 60 * 1000);
    batchFindUnique.mockResolvedValue(batch({
      status: "processing",
      attemptedAt: staleAt,
      updatedAt: staleAt,
      items: [pushItem("item-1", 100, { status: "error" })]
    }));
    findBlingProductStore.mockResolvedValue(binding(100, {
      preco: 94.9,
      precoPromocional: 0
    }));

    const result = await executeBlingPricePush(executeInput());

    expect(result.items).toEqual([{
      id: "item-1",
      status: "already_updated",
      message: null
    }]);
    expect(findBlingProductStore).toHaveBeenCalledOnce();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(batchUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "batch-1",
        projectId: "project-1",
        status: "processing",
        updatedAt: { lte: new Date(now.getTime() - 5 * 60 * 1000) }
      },
      data: {
        status: "processing",
        attemptedAt: now,
        requestedById: "user-1"
      }
    });
  });

  it("perda do lease antes do PUT aborta sem escrita externa", async () => {
    const staleAt = new Date(now.getTime() - 10 * 60 * 1000);
    batchFindUnique.mockResolvedValue(batch({
      status: "processing",
      attemptedAt: staleAt,
      updatedAt: staleAt,
      items: [pushItem("item-1", 100, { status: "error" })]
    }));
    batchUpdateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(findBlingProductStore).toHaveBeenCalledOnce();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("barrier: PUT aplicado e lease perdido impedem auditoria antiga; recovery audita via GET", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    updateBlingProductStorePrice.mockImplementationOnce(async () => {
      batchUpdateMany.mockResolvedValue({ count: 0 });
      return {
        bindingId: "binding-100",
        priceCents: 9_490,
        promotionalPriceCents: 0
      };
    });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(updateBlingProductStorePrice).toHaveBeenCalledOnce();
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(batchUpdate).not.toHaveBeenCalled();

    const staleAt = new Date(now.getTime() - 10 * 60 * 1000);
    batchUpdateMany.mockResolvedValue({ count: 1 });
    batchFindUnique.mockResolvedValueOnce(batch({
      status: "processing",
      attemptedAt: staleAt,
      updatedAt: staleAt,
      items: [pushItem("item-1", 100, { status: "ready" })]
    }));
    findBlingProductStore.mockResolvedValueOnce(binding(100, {
      preco: 94.9,
      precoPromocional: 0
    }));

    const recovered = await executeBlingPricePush(executeInput());

    expect(recovered.items).toEqual([{
      id: "item-1",
      status: "already_updated",
      message: null
    }]);
    expect(updateBlingProductStorePrice).toHaveBeenCalledOnce();
    expect(itemUpdate).toHaveBeenCalledOnce();
  });

  it("resultado de erro também não é persistido depois da perda do lease", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    loadApprovalState.mockImplementationOnce(async () => {
      batchUpdateMany.mockResolvedValue({ count: 0 });
      return {
        status: "stale",
        reason: "aprovação mudou"
      };
    });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(findBlingProductStore).not.toHaveBeenCalled();
  });

  it("barrier ordem configuração-primeiro: recheck aborta o CAS sem rede", async () => {
    configFindUnique.mockResolvedValue({
      id: "config-1",
      projectId: "project-1",
      marketplace: "shopee",
      blingStoreId: "99",
      blingStoreName: "Outra loja",
      updatedAt: new Date("2026-07-27T15:56:00Z")
    });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(batchUpdateMany).toHaveBeenCalledOnce();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("usa transicao condicional para impedir que um segundo chamador execute o lote", async () => {
    batchUpdateMany.mockResolvedValue({ count: 0 });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(batchUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "batch-1",
        projectId: "project-1",
        status: "preview",
        expiresAt: { gt: now }
      },
      data: {
        status: "processing",
        attemptedAt: now,
        requestedById: "user-1"
      }
    });
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("não inicia rede quando o recheck transacional vê configuração nova", async () => {
    configFindUnique.mockResolvedValueOnce({
      blingStoreId: "99",
      blingStoreName: "Outra loja",
      updatedAt: new Date("2026-07-27T16:00:00Z")
    });

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(batchUpdateMany).toHaveBeenCalledOnce();
    expect(findBlingProductStore).not.toHaveBeenCalled();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it("marca conflito sem PUT quando preco normal ou promocional divergiu do snapshot", async () => {
    findBlingProductStore
      .mockResolvedValueOnce(binding(100, { preco: 90 }))
      .mockResolvedValueOnce(binding(101, { precoPromocional: 80 }))
      .mockResolvedValueOnce(binding(102));

    const result = await executeBlingPricePush(executeInput());

    expect(result.status).toBe("partial");
    expect(result.items.map((item) => item.status)).toEqual([
      "conflict",
      "conflict",
      "sent"
    ]);
    expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(1);
    expect(updateBlingProductStorePrice.mock.calls[0][0].binding.id)
      .toBe("binding-102");
  });

  it("preserva o bloqueio de envio incerto mesmo voltando ao fluxo antigo", async () => {
    openPlan.mockResolvedValue({ id: "pendente" });
    const result = await executeBlingPricePush(executeInput());
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(result.items.every(i => i.message?.includes("multiloja"))).toBe(true);
  });

  it("exige outra prévia depois de nova aprovação pelo mesmo valor", async () => {
    approvalFindUnique.mockResolvedValue({
      id: "approval-1", marketplace: "shopee", approvedAt: now, updatedAt: now, clientDecisions: []
    });
    const result = await executeBlingPricePush(executeInput());
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(result.items.every(i => i.message?.includes("prévia"))).toBe(true);
  });

  it("bloqueia o lote da família se o cliente pedir ajuste durante a consulta ao Bling", async () => {
    let pending = false;
    approvalFindUnique.mockImplementation(async () => ({
      id: "approval-1", marketplace: "shopee", approvedAt: new Date(0), updatedAt: new Date(0),
      clientDecisions: pending ? [{ decision: "changes", createdAt: new Date(), priceCents: 9490 }] : []
    }));
    findBlingProductStore.mockImplementation(async (_, id) => { pending = true; return binding(id); });
    const result = await executeBlingPricePush(executeInput());
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(result.items.every(i => i.message?.includes("cliente pediu ajuste"))).toBe(true);
  });

  it("relê aprovação antes de cada PUT e falha fechado se ela ficou desatualizada", async () => {
    loadApprovalState
      .mockResolvedValueOnce(approvedState())
      .mockResolvedValueOnce({
        status: "stale",
        reason: "Os dados usados na aprovação mudaram."
      })
      .mockResolvedValueOnce(approvedState());

    const result = await executeBlingPricePush(executeInput());

    expect(loadApprovalState).toHaveBeenCalledTimes(3);
    expect(result.items.map((item) => item.status)).toEqual([
      "sent",
      "error",
      "sent"
    ]);
    expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("partial");
  });

  it("não confia em already_updated da prévia e revalida aprovação e vínculo", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [
        pushItem("item-1", 100, {
          status: "already_updated",
          oldPriceCents: 9_490,
          oldPromotionalPriceCents: 0
        })
      ]
    }));
    loadApprovalState.mockResolvedValueOnce({
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    });

    const stale = await executeBlingPricePush(executeInput());
    expect(stale.items).toEqual([expect.objectContaining({ status: "error" })]);
    expect(loadApprovalState).toHaveBeenCalledOnce();
    expect(findBlingProductStore).not.toHaveBeenCalled();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();

    batchFindUnique.mockResolvedValue(batch({
      items: [
        pushItem("item-1", 100, {
          status: "already_updated",
          oldPriceCents: 9_490,
          oldPromotionalPriceCents: 0
        })
      ]
    }));
    batchUpdateMany.mockResolvedValueOnce({ count: 1 });
    loadApprovalState.mockResolvedValueOnce(approvedState());
    findBlingProductStore.mockResolvedValueOnce(binding(100, {
      preco: 95,
      precoPromocional: 0
    }));

    const changed = await executeBlingPricePush(executeInput());
    expect(changed.items).toEqual([
      expect.objectContaining({ status: "conflict" })
    ]);
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("publica pai e variacoes com concorrencia maxima dois e promocional sempre zero", async () => {
    let inFlight = 0;
    let maximumInFlight = 0;
    const releases: Array<() => void> = [];
    updateBlingProductStorePrice.mockImplementation(
      async (input: any) => {
        inFlight += 1;
        maximumInFlight = Math.max(maximumInFlight, inFlight);
        await new Promise<void>((resolve) => releases.push(resolve));
        inFlight -= 1;
        return {
          bindingId: input.binding.id,
          priceCents: input.approvedPriceCents,
          promotionalPriceCents: 0
        };
      }
    );

    const pending = executeBlingPricePush(executeInput());
    await vi.waitFor(() =>
      expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(2)
    );
    expect(maximumInFlight).toBe(2);
    expect(updateBlingProductStorePrice.mock.calls.every(
      ([input]) => input.approvedPriceCents === 9_490
    )).toBe(true);
    releases.splice(0).forEach((release) => release());
    await vi.waitFor(() =>
      expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(3)
    );
    releases.splice(0).forEach((release) => release());

    const result = await pending;
    expect(maximumInFlight).toBe(2);
    expect(result.status).toBe("success");
    expect(result.items.map((item) => item.status)).toEqual([
      "sent",
      "sent",
      "sent"
    ]);
    expect(itemUpdate.mock.calls.every(
      ([input]) => input.data.newPromotionalPriceCents === 0
    )).toBe(true);
  });

  it("não envia item confirmado e reconhece vínculo que já está no alvo com promocional zero", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [
        pushItem("item-1", 100, { status: "sent" }),
        pushItem("item-2", 101, {
          status: "already_updated",
          oldPriceCents: 9_490,
          oldPromotionalPriceCents: 0
        })
      ]
    }));
    findBlingProductStore.mockResolvedValueOnce(binding(101, {
      preco: 94.9,
      precoPromocional: 0
    }));

    const result = await executeBlingPricePush(executeInput());

    expect(result.items.map((item) => item.status)).toEqual([
      "sent",
      "already_updated"
    ]);
    expect(loadApprovalState).toHaveBeenCalledOnce();
    expect(findBlingProductStore).toHaveBeenCalledOnce();
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("nova confirmação após PUT incerto começa com GET e não duplica escrita já aplicada", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    updateBlingProductStorePrice.mockRejectedValueOnce(
      new MockBlingExternalError({
        message: "PUT terminou sem resposta",
        status: null,
        operation: "update_product_store",
        retryable: true,
        globalUnavailable: true
      })
    );

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 502,
      result: {
        items: [expect.objectContaining({ status: "error" })]
      }
    });
    expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(1);

    batchFindUnique.mockResolvedValueOnce(batch({
      id: "batch-explicit-retry",
      items: [pushItem("item-explicit-retry", 100)]
    }));
    findBlingProductStore.mockResolvedValueOnce(binding(100, {
      preco: 94.9,
      precoPromocional: 0
    }));

    const retried = await executeBlingPricePush(executeInput({
      batchId: "batch-explicit-retry"
    }));

    expect(retried.items).toEqual([
      expect.objectContaining({ status: "already_updated" })
    ]);
    expect(findBlingProductStore).toHaveBeenCalledTimes(2);
    expect(updateBlingProductStorePrice).toHaveBeenCalledTimes(1);
  });

  it("contém exceção inesperada ao buscar aprovação e finaliza o lote", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    approvalFindUnique.mockRejectedValueOnce(new Error("database down"));

    const result = await executeBlingPricePush(executeInput());

    expect(result).toMatchObject({
      status: "failed",
      items: [{ status: "error", message: "database down" }]
    });
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
    expect(batchUpdate).toHaveBeenLastCalledWith({
      where: {
        id: "batch-1",
        status: "processing",
        attemptedAt: now
      },
      data: {
        status: "failed",
        successItems: 0,
        failedItems: 1,
        confirmedAt: now
      }
    });
  });

  it("finaliza best-effort e retorna falha retryable se a auditoria do item falhar", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    let durableItem: Record<string, unknown> | null = null;
    let durableBatch: Record<string, unknown> | null = null;
    batchUpdate.mockImplementationOnce(
      async ({ data }: { data: Record<string, unknown> }) => {
        durableBatch = data;
        return data;
      }
    );
    itemUpdate
      .mockRejectedValueOnce(new Error("audit database down"))
      .mockImplementationOnce(
        async ({ data }: { data: Record<string, unknown> }) => {
          durableItem = data;
          return data;
        }
      );

    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 503,
      result: {
        status: "failed",
        items: [{
          status: "sent",
          message: expect.stringContaining("auditoria")
        }]
      }
    });
    expect(updateBlingProductStorePrice).toHaveBeenCalledOnce();
    expect(batchUpdate).toHaveBeenCalledOnce();
    expect(batchUpdate).toHaveBeenCalledWith({
      where: {
        id: "batch-1",
        status: "processing",
        attemptedAt: now
      },
      data: {
        status: "failed",
        successItems: 0,
        failedItems: 1,
        confirmedAt: now
      }
    });
    expect(durableBatch).not.toBeNull();
    expect(durableItem).not.toBeNull();
    const persistedBatch = durableBatch as unknown as Record<string, unknown>;
    const persistedItem = durableItem as unknown as Record<string, unknown>;
    expect(persistedBatch.status).not.toBe("success");
    expect(persistedBatch).toMatchObject({
      status: "failed",
      failedItems: 1
    });
    expect(itemUpdate).toHaveBeenCalledTimes(2);
    expect(persistedItem).toMatchObject({
      status: "error",
      httpStatus: null,
      errorMessage: expect.stringContaining("auditoria")
    });

    batchFindUnique.mockResolvedValueOnce(batch({
      status: persistedBatch.status,
      items: [
        pushItem("item-1", 100, {
          status: persistedItem.status,
          errorMessage: persistedItem.errorMessage
        })
      ]
    }));
    await expect(executeBlingPricePush(executeInput())).rejects.toMatchObject({
      status: 409
    });
    expect(updateBlingProductStorePrice).toHaveBeenCalledOnce();
  });

  it("marca conflito se o vínculo foi substituído mesmo já estando no preço alvo", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [
        pushItem("item-1", 100, {
          status: "already_updated",
          oldPriceCents: 9_490,
          oldPromotionalPriceCents: 0
        })
      ]
    }));
    findBlingProductStore.mockResolvedValueOnce(binding(100, {
      id: "binding-replacement",
      preco: 94.9,
      precoPromocional: 0
    }));

    const result = await executeBlingPricePush(executeInput());

    expect(result.items).toEqual([
      expect.objectContaining({ status: "conflict" })
    ]);
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });

  it("registra horários reais por item em vez do horário único do lote", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    const confirmed = new Date("2026-07-27T16:00:03.000Z");
    updateBlingProductStorePrice.mockImplementationOnce(async () => {
      vi.setSystemTime(confirmed);
      return {
        bindingId: "binding-100",
        priceCents: 9_490,
        promotionalPriceCents: 0,
        httpStatus: 200
      };
    });

    await executeBlingPricePush(executeInput());

    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: "item-1" },
      data: expect.objectContaining({
        attemptedAt: now,
        confirmedAt: confirmed,
        httpStatus: 200
      })
    });
  });

  it("isola falha individual, persiste cada resultado e finaliza lote parcial", async () => {
    updateBlingProductStorePrice
      .mockResolvedValueOnce({
        bindingId: "binding-100",
        priceCents: 9_490,
        promotionalPriceCents: 0
      })
      .mockRejectedValueOnce(new Error("Bling indisponível"))
      .mockResolvedValueOnce({
        bindingId: "binding-102",
        priceCents: 9_490,
        promotionalPriceCents: 0
      });

    const result = await executeBlingPricePush(executeInput());

    expect(result.status).toBe("partial");
    expect(result.items.map((item) => item.status)).toEqual([
      "sent",
      "error",
      "sent"
    ]);
    expect(itemUpdate).toHaveBeenCalledTimes(3);
    expect(batchUpdate).toHaveBeenLastCalledWith({
      where: {
        id: "batch-1",
        status: "processing",
        attemptedAt: now
      },
      data: {
        status: "partial",
        successItems: 2,
        failedItems: 1,
        confirmedAt: now
      }
    });
  });

  it("mantém missing_link individual e classifica lote totalmente malsucedido como failed", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [
        pushItem("item-1", 100, {
          status: "missing_link",
          blingProductStoreId: null
        }),
        pushItem("item-2", 101)
      ]
    }));
    findBlingProductStore.mockResolvedValue({ status: "missing" });

    const result = await executeBlingPricePush(executeInput());

    expect(result.status).toBe("failed");
    expect(result.items.map((item) => item.status)).toEqual([
      "missing_link",
      "missing_link"
    ]);
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
  });
});

describe("POST /api/projects/:id/bling-prices/push", () => {
  it("aplica sessão e acesso ao projeto antes de executar", async () => {
    getSessionUser.mockResolvedValueOnce(null);
    expect((await POST(postRequest({ batchId: "batch-1" }), routeContext)).status)
      .toBe(401);

    getSessionUser.mockResolvedValueOnce(user);
    projectFindUnique.mockResolvedValueOnce(project);
    ensureProjectAccess.mockResolvedValueOnce(false);
    expect((await POST(postRequest({ batchId: "batch-1" }), routeContext)).status)
      .toBe(403);

    expect(batchFindUnique).not.toHaveBeenCalled();
  });

  it("retorna 409 para conflito global e 200 mesmo com falha individual", async () => {
    batchUpdateMany.mockResolvedValueOnce({ count: 0 });
    const conflict = await POST(
      postRequest({ batchId: "batch-1" }),
      routeContext
    );
    expect(conflict.status).toBe(409);

    batchUpdateMany.mockResolvedValueOnce({ count: 1 });
    updateBlingProductStorePrice.mockRejectedValueOnce(
      new Error("falha individual")
    );
    const partial = await POST(
      postRequest({ batchId: "batch-1" }),
      routeContext
    );
    expect(partial.status).toBe(200);
    expect(await partial.json()).toMatchObject({
      ok: true,
      result: { status: "partial" }
    });
  });

  it("retorna 502 somente quando nenhum item pode ser processado por indisponibilidade externa global", async () => {
    findBlingProductStore.mockRejectedValue(
      new MockBlingExternalError({
        message: "Erro ao buscar vinculo produto-loja do Bling (HTTP 503)",
        status: 503,
        operation: "find_product_store",
        retryable: true,
        globalUnavailable: true
      })
    );

    const response = await POST(
      postRequest({ batchId: "batch-1" }),
      routeContext
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      ok: false,
      result: {
        status: "failed",
        items: [
          { status: "error" },
          { status: "error" },
          { status: "error" }
        ]
      }
    });
  });

  it.each([400, 401, 404])(
    "não converte HTTP %i do Bling em indisponibilidade global",
    async (status) => {
      batchFindUnique.mockResolvedValue(batch({
        items: [pushItem("item-1", 100)]
      }));
      findBlingProductStore.mockRejectedValueOnce(
        new MockBlingExternalError({
          message: `Bling HTTP ${status}`,
          status,
          operation: "find_product_store",
          retryable: false,
          globalUnavailable: false
        })
      );

      const response = await POST(
        postRequest({ batchId: "batch-1" }),
        routeContext
      );

      expect(response.status).toBe(200);
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: "item-1" },
        data: expect.objectContaining({ httpStatus: status })
      });
    }
  );

  it.each([
    [null, "network"],
    [429, "rate limit"],
    [500, "server error"]
  ])(
    "retorna 502 para indisponibilidade global retryable %s (%s)",
    async (status, label) => {
      batchFindUnique.mockResolvedValue(batch({
        items: [pushItem("item-1", 100)]
      }));
      findBlingProductStore.mockRejectedValueOnce(
        new MockBlingExternalError({
          message: String(label),
          status,
          operation: "find_product_store",
          retryable: true,
          globalUnavailable: true
        })
      );

      const response = await POST(
        postRequest({ batchId: "batch-1" }),
        routeContext
      );

      expect(response.status).toBe(502);
      expect(itemUpdate).toHaveBeenCalledWith({
        where: { id: "item-1" },
        data: expect.objectContaining({ httpStatus: status })
      });
    }
  );

  it("não converte falha de confirmação em indisponibilidade global", async () => {
    batchFindUnique.mockResolvedValue(batch({
      items: [pushItem("item-1", 100)]
    }));
    updateBlingProductStorePrice.mockRejectedValueOnce(
      new MockBlingExternalError({
        message: "Não foi possível confirmar",
        status: null,
        operation: "confirm_product_store",
        retryable: false,
        globalUnavailable: false
      })
    );

    const response = await POST(
      postRequest({ batchId: "batch-1" }),
      routeContext
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      result: { status: "failed" }
    });
  });

  it("valida corpo obrigatório", async () => {
    const response = await POST(postRequest({ batchId: " " }), routeContext);
    expect(response.status).toBe(400);
    expect(batchFindUnique).not.toHaveBeenCalled();
  });
});

void BlingPricePushError;
