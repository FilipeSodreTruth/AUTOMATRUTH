import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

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
