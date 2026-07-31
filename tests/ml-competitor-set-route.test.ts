import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({ verifyToken: vi.fn() }));

const {
  competitorSetFindUnique,
  competitorSetUpdate,
  productFindUnique,
  selectionCount,
  selectionFindFirst,
  selectionUpdateMany,
  transaction,
  userFindUnique
} = vi.hoisted(() => ({
  competitorSetFindUnique: vi.fn(),
  competitorSetUpdate: vi.fn(),
  productFindUnique: vi.fn(),
  selectionCount: vi.fn(),
  selectionFindFirst: vi.fn(),
  selectionUpdateMany: vi.fn(),
  transaction: vi.fn(),
  userFindUnique: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    user: { findUnique: userFindUnique },
    productMlCompetitorSet: {
      findUnique: competitorSetFindUnique,
      update: competitorSetUpdate
    },
    productMlCompetitorSelection: {
      findFirst: selectionFindFirst,
      updateMany: selectionUpdateMany,
      count: selectionCount
    },
    $transaction: transaction
  }
}));

vi.mock("@/lib/pricing-competitor-set", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pricing-competitor-set")>()),
  resolvePricingRoot: vi.fn()
}));

import {
  GET,
  PATCH
} from "@/app/api/products/[id]/ml-competitors/route";
import {
  POST as REFRESH_POST
} from "@/app/api/products/[id]/ml-competitors/browser-refresh/route";
import { verifyToken } from "@/lib/auth-token";
import {
  resolvePricingRoot
} from "@/lib/pricing-competitor-set";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "u1", email: "u@x", name: null, role: "operador", theme: null };
const child = {
  id: "child",
  projectId: "p1",
  sku: "FILHO",
  gtin: null,
  brand: "Marca",
  originalName: "Produto Filho",
  parentSku: "PAI",
  relationType: "variation",
  project: { id: "p1", ownerId: "u1" }
};
const root = {
  id: "parent",
  projectId: "p1",
  sku: "PAI",
  gtin: null,
  brand: "Marca",
  originalName: "Produto Pai",
  parentSku: null,
  relationType: "product"
};
const competitorSet = {
  id: "set-1",
  rootProductReviewId: "parent",
  status: "active",
  refreshFlowId: "f1",
  refreshExpectedCount: 2,
  refreshCompletedCount: 0,
  lastRefreshedAt: new Date("2026-07-25T12:00:00.000Z"),
  selections: [
    {
      id: "selection-1",
      mlItemId: "MLB1",
      title: "Concorrente 1",
      permalink: "https://produto.mercadolivre.com.br/MLB-1",
      imageUrl: null,
      sellerId: "seller-1",
      catalogProductId: null,
      isActive: true,
      lastCapturedPrice: 100,
      lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
      lastCaptureStatus: "updated",
      lastRefreshFlowId: "f1"
    },
    {
      id: "selection-2",
      mlItemId: "MLB2",
      title: "Concorrente 2",
      permalink: "https://produto.mercadolivre.com.br/MLB-2",
      imageUrl: null,
      sellerId: "seller-2",
      catalogProductId: null,
      isActive: false,
      lastCapturedPrice: 999,
      lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
      lastCaptureStatus: "updated",
      lastRefreshFlowId: "f1"
    }
  ]
};
const routeContext = { params: Promise.resolve({ id: "child" }) };
const refreshContext = { params: Promise.resolve({ id: "parent" }) };
const future = Math.floor(Date.now() / 1000) + 600;
const scopedToken = {
  scope: "extension_pricing_competitors",
  competitorMode: "refresh",
  sub: "u1",
  projectId: "p1",
  productReviewId: "parent",
  flowId: "f1",
  exp: future
};

function jsonRequest(
  url: string,
  method: "PATCH" | "POST",
  body: Record<string, unknown>
) {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  vi.mocked(verifyToken).mockReset();
  vi.mocked(resolvePricingRoot).mockReset();
  productFindUnique.mockReset();
  competitorSetFindUnique.mockReset();
  competitorSetUpdate.mockReset();
  selectionCount.mockReset();
  selectionFindFirst.mockReset();
  selectionUpdateMany.mockReset();
  transaction.mockReset();
  userFindUnique.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as any);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(verifyToken).mockResolvedValue(scopedToken as any);
  vi.mocked(resolvePricingRoot).mockResolvedValue(root as any);
  productFindUnique.mockResolvedValue(child);
  userFindUnique.mockResolvedValue(user);
  competitorSetFindUnique.mockResolvedValue(competitorSet);
  competitorSetUpdate.mockResolvedValue({ ...competitorSet, status: "refreshing", refreshCompletedCount: 1 });
  selectionFindFirst.mockResolvedValue({
    id: "selection-1",
    competitorSetId: "set-1",
    mlItemId: "MLB1",
    refreshFlowId: "f1",
    lastRefreshFlowId: null,
    competitorSet: {
      id: "set-1",
      refreshFlowId: "f1",
      refreshExpectedCount: 2,
      refreshCompletedCount: 0
    }
  });
  selectionUpdateMany.mockResolvedValue({ count: 1 });
  selectionCount.mockResolvedValue(1);
  transaction.mockImplementation(async (callback) => callback({
    productMlCompetitorSet: { update: competitorSetUpdate },
    productMlCompetitorSelection: {
      findFirst: selectionFindFirst,
      updateMany: selectionUpdateMany,
      count: selectionCount
    }
  }));
});

describe("GET /api/products/[id]/ml-competitors", () => {
  it("devolve o conjunto do pai para uma variacao autorizada e calcula a media ativa", async () => {
    const response = await GET(
      new Request("http://localhost/api/products/child/ml-competitors"),
      routeContext
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      rootProductId: "parent",
      rootProductName: "Produto Pai",
      status: "active",
      activeCount: 1,
      capturedAverage: 100
    });
    expect(body.selections).toHaveLength(2);
    expect(resolvePricingRoot).toHaveBeenCalledWith(expect.objectContaining({ id: "child" }));
  });

  it("nao revela conjunto de produto sem acesso ao projeto", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await GET(
      new Request("http://localhost/api/products/child/ml-competitors"),
      routeContext
    );

    expect(response.status).toBe(404);
    expect(competitorSetFindUnique).not.toHaveBeenCalled();
  });

  it("nao considera preco inicial capturado como refresh concluido", async () => {
    competitorSetFindUnique.mockResolvedValue({
      ...competitorSet,
      lastRefreshedAt: null,
      selections: [{
        ...competitorSet.selections[0],
        lastCaptureStatus: "captured",
        lastCapturedPrice: 100
      }]
    });

    const response = await GET(
      new Request("http://localhost/api/products/child/ml-competitors"),
      routeContext
    );
    const body = await response.json();

    expect(body.hasSuccessfulRefresh).toBe(false);
    expect(body.capturedAverage).toBeNull();
  });
});

describe("PATCH /api/products/[id]/ml-competitors", () => {
  it("desativa somente selecao pertencente ao conjunto do produto", async () => {
    selectionFindFirst.mockResolvedValue(null);

    const response = await PATCH(
      jsonRequest(
        "http://localhost/api/products/child/ml-competitors",
        "PATCH",
        { selectionId: "foreign", isActive: false }
      ),
      routeContext
    );

    expect(response.status).toBe(404);
    expect(selectionUpdateMany).not.toHaveBeenCalled();
    expect(selectionFindFirst).toHaveBeenCalledWith({
      where: {
        id: "foreign",
        competitorSet: { rootProductReviewId: "parent" }
      },
      select: { id: true }
    });
  });

  it("rejeita campos extras e nunca converte a desativacao em exclusao", async () => {
    const response = await PATCH(
      jsonRequest(
        "http://localhost/api/products/child/ml-competitors",
        "PATCH",
        { selectionId: "selection-1", isActive: false, hardDelete: true }
      ),
      routeContext
    );

    expect(response.status).toBe(400);
    expect(selectionUpdateMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/products/[id]/ml-competitors/browser-refresh", () => {
  function refreshRequest(
    body: Record<string, unknown>,
    token = "scoped-token"
  ) {
    return jsonRequest(
      `http://localhost/api/products/parent/ml-competitors/browser-refresh?token=${token}`,
      "POST",
      body
    );
  }

  it("rejeita token de outro flow sem consultar a selecao", async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...scopedToken, flowId: "outro-flow" } as any);

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: 99.9,
        available: true,
        captureStatus: "updated",
        rawData: "{}"
      }),
      refreshContext
    );

    expect(response.status).toBe(403);
    expect(selectionFindFirst).not.toHaveBeenCalled();
    expect(selectionUpdateMany).not.toHaveBeenCalled();
  });

  it("rejeita token de selecao no callback de refresh", async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...scopedToken, competitorMode: "select" } as any);

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: 99.9,
        available: true,
        captureStatus: "updated",
        rawData: "{}"
      }, "select-token"),
      refreshContext
    );

    expect(response.status).toBe(401);
    expect(selectionFindFirst).not.toHaveBeenCalled();
    expect(selectionUpdateMany).not.toHaveBeenCalled();
  });

  it("rejeita estado de captura inconsistente antes de alterar dados", async () => {
    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: null,
        available: false,
        captureStatus: "updated",
        rawData: "{}"
      }),
      refreshContext
    );

    expect(response.status).toBe(400);
    expect(productFindUnique).not.toHaveBeenCalled();
    expect(selectionUpdateMany).not.toHaveBeenCalled();
  });

  it("registra resultado intermediario sem ativar o conjunto inteiro", async () => {
    productFindUnique.mockResolvedValue({ ...root, project: child.project });

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: 99.9,
        available: true,
        captureStatus: "updated",
        rawData: "{\"source\":\"pdp\"}"
      }),
      refreshContext
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      rootProductId: "parent",
      mlItemId: "MLB1",
      status: "updated",
      completed: false
    });
    expect(selectionFindFirst).toHaveBeenCalledWith({
      where: {
        mlItemId: "MLB1",
        refreshFlowId: "f1",
        competitorSet: {
          rootProductReviewId: "parent",
          refreshFlowId: "f1"
        }
      },
      select: expect.any(Object)
    });
    expect(selectionUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "selection-1",
        refreshFlowId: "f1",
        OR: [
          { lastRefreshFlowId: null },
          { lastRefreshFlowId: { not: "f1" } }
        ]
      },
      data: {
        lastCapturedAt: expect.any(Date),
        lastCapturedPrice: 99.9,
        lastCaptureStatus: "updated",
        lastRefreshFlowId: "f1",
        rawData: "{\"source\":\"pdp\"}"
      }
    });
    expect(competitorSetUpdate).toHaveBeenCalledWith({
      where: { id: "set-1", refreshFlowId: "f1" },
      data: { refreshCompletedCount: { increment: 1 } }
    });
    expect(competitorSetUpdate).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "active" })
    }));
  });

  it("ativa o conjunto somente quando o ultimo resultado do fluxo chega", async () => {
    productFindUnique.mockResolvedValue({ ...root, project: child.project });
    competitorSetUpdate
      .mockResolvedValueOnce({ ...competitorSet, status: "refreshing", refreshCompletedCount: 2 })
      .mockResolvedValueOnce({ ...competitorSet, status: "active", refreshCompletedCount: 2 });

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: 99.9,
        available: true,
        captureStatus: "updated",
        rawData: "{}"
      }),
      refreshContext
    );
    const body = await response.json();

    expect(body.completed).toBe(true);
    expect(selectionCount).toHaveBeenCalledWith({
      where: {
        competitorSetId: "set-1",
        isActive: true,
        lastCapturedPrice: { gt: 0 },
        lastCaptureStatus: "updated",
        lastRefreshFlowId: "f1"
      }
    });
    expect(competitorSetUpdate).toHaveBeenLastCalledWith({
      where: { id: "set-1", refreshFlowId: "f1" },
      data: {
        status: "active",
        lastRefreshedAt: expect.any(Date)
      }
    });
  });

  it("limpa o preco anterior quando o anuncio fica indisponivel", async () => {
    productFindUnique.mockResolvedValue({ ...root, project: child.project });

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: null,
        available: false,
        captureStatus: "unavailable",
        rawData: "{\"source\":\"pdp\"}"
      }),
      refreshContext
    );

    expect(response.status).toBe(200);
    expect(selectionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        lastCapturedPrice: null,
        lastCaptureStatus: "unavailable",
        lastRefreshFlowId: "f1"
      })
    }));
  });

  it("preserva o preco anterior quando a captura falha sem confirmar indisponibilidade", async () => {
    productFindUnique.mockResolvedValue({ ...root, project: child.project });

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: null,
        available: false,
        captureStatus: "capture_failed",
        rawData: "{\"reason\":\"price_not_found\"}"
      }),
      refreshContext
    );

    expect(response.status).toBe(200);
    expect(selectionUpdateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "selection-1" }),
      data: {
        lastCapturedAt: expect.any(Date),
        lastCaptureStatus: "capture_failed",
        lastRefreshFlowId: "f1",
        rawData: "{\"reason\":\"price_not_found\"}"
      }
    });
    expect(competitorSetUpdate).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "stale" })
    }));
  });

  it("preserva o preco quando a identidade carregada diverge do MLB selecionado", async () => {
    productFindUnique.mockResolvedValue({ ...root, project: child.project });

    const response = await REFRESH_POST(
      refreshRequest({
        flowId: "f1",
        mlItemId: "MLB1",
        price: null,
        available: false,
        captureStatus: "identity_mismatch",
        rawData: "{\"actualMlItemId\":\"MLB999\"}"
      }),
      refreshContext
    );

    expect(response.status).toBe(200);
    expect(selectionUpdateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "selection-1" }),
      data: {
        lastCapturedAt: expect.any(Date),
        lastCaptureStatus: "identity_mismatch",
        lastRefreshFlowId: "f1",
        rawData: "{\"actualMlItemId\":\"MLB999\"}"
      }
    });
    expect(competitorSetUpdate).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "stale" })
    }));
  });
});
