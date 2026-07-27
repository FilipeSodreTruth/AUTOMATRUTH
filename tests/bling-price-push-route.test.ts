import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  approvalFindUnique,
  batchFindUnique,
  batchUpdate,
  batchUpdateMany,
  canAccessProject,
  configFindUnique,
  findBlingProductStore,
  getSessionUser,
  itemUpdate,
  loadApprovalState,
  projectFindUnique,
  updateBlingProductStorePrice
} = vi.hoisted(() => ({
  approvalFindUnique: vi.fn(),
  batchFindUnique: vi.fn(),
  batchUpdate: vi.fn(),
  batchUpdateMany: vi.fn(),
  canAccessProject: vi.fn(),
  configFindUnique: vi.fn(),
  findBlingProductStore: vi.fn(),
  getSessionUser: vi.fn(),
  itemUpdate: vi.fn(),
  loadApprovalState: vi.fn(),
  projectFindUnique: vi.fn(),
  updateBlingProductStorePrice: vi.fn()
}));

vi.mock("@/lib/session", () => ({ getSessionUser }));
vi.mock("@/lib/project-context", () => ({ canAccessProject }));
vi.mock("@/lib/marketplace-pricing", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/marketplace-pricing")>();
  return { ...original, loadApprovalState };
});
vi.mock("@/lib/bling-product-stores", () => ({
  findBlingProductStore,
  updateBlingProductStorePrice
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    marketplacePriceApproval: { findUnique: approvalFindUnique },
    blingPricePushBatch: {
      findUnique: batchFindUnique,
      updateMany: batchUpdateMany,
      update: batchUpdate
    },
    blingPricePushItem: { update: itemUpdate }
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
  for (const mock of [
    approvalFindUnique,
    batchFindUnique,
    batchUpdate,
    batchUpdateMany,
    canAccessProject,
    configFindUnique,
    findBlingProductStore,
    getSessionUser,
    itemUpdate,
    loadApprovalState,
    projectFindUnique,
    updateBlingProductStorePrice
  ]) {
    mock.mockReset();
  }

  getSessionUser.mockResolvedValue(user);
  canAccessProject.mockReturnValue(true);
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
  approvalFindUnique.mockResolvedValue({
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
  it.each([
    ["outro projeto", { projectId: "project-2" }],
    ["lote expirado", { expiresAt: new Date("2026-07-27T15:59:59Z") }],
    ["lote em processamento", { status: "processing" }],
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

  it("rejeita quando a configuracao de marketplace ou loja mudou desde a previa", async () => {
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
    expect(batchUpdateMany).not.toHaveBeenCalled();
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
        attemptedAt: now
      }
    });
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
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
        pushItem("item-2", 101)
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
    expect(updateBlingProductStorePrice).not.toHaveBeenCalled();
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
      where: { id: "batch-1" },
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
    findBlingProductStore.mockResolvedValueOnce({ status: "missing" });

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
    canAccessProject.mockReturnValueOnce(false);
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
      new Error("Erro ao buscar vinculo produto-loja do Bling (HTTP 503)")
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

  it("valida corpo obrigatório", async () => {
    const response = await POST(postRequest({ batchId: " " }), routeContext);
    expect(response.status).toBe(400);
    expect(batchFindUnique).not.toHaveBeenCalled();
  });
});

void BlingPricePushError;
