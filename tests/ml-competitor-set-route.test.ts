import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({ verifyToken: vi.fn() }));

const {
  competitorSetFindUnique,
  competitorSetUpdate,
  productFindUnique,
  selectionFindFirst,
  selectionUpdate,
  userFindUnique
} = vi.hoisted(() => ({
  competitorSetFindUnique: vi.fn(),
  competitorSetUpdate: vi.fn(),
  productFindUnique: vi.fn(),
  selectionFindFirst: vi.fn(),
  selectionUpdate: vi.fn(),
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
      update: selectionUpdate
    }
  }
}));

vi.mock("@/lib/pricing-competitor-set", () => ({
  getActiveCompetitorSelections: vi.fn(),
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
  getActiveCompetitorSelections,
  resolvePricingRoot
} from "@/lib/pricing-competitor-set";
import { canAccessProject } from "@/lib/project-context";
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
      lastCaptureStatus: "updated"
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
      lastCaptureStatus: "updated"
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
  vi.mocked(canAccessProject).mockReset();
  vi.mocked(verifyToken).mockReset();
  vi.mocked(resolvePricingRoot).mockReset();
  vi.mocked(getActiveCompetitorSelections).mockReset();
  productFindUnique.mockReset();
  competitorSetFindUnique.mockReset();
  competitorSetUpdate.mockReset();
  selectionFindFirst.mockReset();
  selectionUpdate.mockReset();
  userFindUnique.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as any);
  vi.mocked(canAccessProject).mockReturnValue(true);
  vi.mocked(verifyToken).mockResolvedValue(scopedToken as any);
  vi.mocked(resolvePricingRoot).mockResolvedValue(root as any);
  vi.mocked(getActiveCompetitorSelections).mockResolvedValue([
    { id: "selection-1", mlItemId: "MLB1", lastCapturedPrice: 100 },
    { id: "selection-3", mlItemId: "MLB3", lastCapturedPrice: 200 }
  ] as any);
  productFindUnique.mockResolvedValue(child);
  userFindUnique.mockResolvedValue(user);
  competitorSetFindUnique.mockResolvedValue(competitorSet);
  competitorSetUpdate.mockResolvedValue({ ...competitorSet, lastRefreshedAt: new Date() });
  selectionFindFirst.mockResolvedValue({
    id: "selection-1",
    competitorSetId: "set-1",
    mlItemId: "MLB1"
  });
  selectionUpdate.mockResolvedValue({
    id: "selection-1",
    mlItemId: "MLB1",
    lastCapturedPrice: 99.9,
    lastCaptureStatus: "updated"
  });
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
      capturedAverage: 150
    });
    expect(body.selections).toHaveLength(2);
    expect(resolvePricingRoot).toHaveBeenCalledWith(expect.objectContaining({ id: "child" }));
    expect(getActiveCompetitorSelections).toHaveBeenCalledWith("parent");
  });

  it("nao revela conjunto de produto sem acesso ao projeto", async () => {
    vi.mocked(canAccessProject).mockReturnValue(false);

    const response = await GET(
      new Request("http://localhost/api/products/child/ml-competitors"),
      routeContext
    );

    expect(response.status).toBe(404);
    expect(competitorSetFindUnique).not.toHaveBeenCalled();
  });

  it("considera uma selecao capturada com preco como workflow concluido", async () => {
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

    expect(body.hasSuccessfulRefresh).toBe(true);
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
    expect(selectionUpdate).not.toHaveBeenCalled();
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
    expect(selectionUpdate).not.toHaveBeenCalled();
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
    expect(selectionUpdate).not.toHaveBeenCalled();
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
    expect(selectionUpdate).not.toHaveBeenCalled();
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
    expect(selectionUpdate).not.toHaveBeenCalled();
  });

  it("atualiza somente o MLB selecionado e registra a atualizacao do conjunto", async () => {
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
      status: "updated"
    });
    expect(selectionFindFirst).toHaveBeenCalledWith({
      where: {
        mlItemId: "MLB1",
        isActive: true,
        competitorSet: { rootProductReviewId: "parent" }
      },
      select: { id: true, competitorSetId: true }
    });
    expect(selectionUpdate).toHaveBeenCalledWith({
      where: { id: "selection-1" },
      data: {
        lastCapturedAt: expect.any(Date),
        lastCapturedPrice: 99.9,
        lastCaptureStatus: "updated",
        rawData: "{\"source\":\"pdp\"}"
      }
    });
    expect(competitorSetUpdate).toHaveBeenCalledWith({
      where: { id: "set-1" },
      data: { lastRefreshedAt: expect.any(Date), status: "active" }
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
    expect(selectionUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        lastCapturedPrice: null,
        lastCaptureStatus: "unavailable"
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
    expect(selectionUpdate).toHaveBeenCalledWith({
      where: { id: "selection-1" },
      data: {
        lastCapturedAt: expect.any(Date),
        lastCaptureStatus: "capture_failed",
        rawData: "{\"reason\":\"price_not_found\"}"
      }
    });
    expect(competitorSetUpdate).toHaveBeenCalledWith({
      where: { id: "set-1" },
      data: { status: "stale" }
    });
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
    expect(selectionUpdate).toHaveBeenCalledWith({
      where: { id: "selection-1" },
      data: {
        lastCapturedAt: expect.any(Date),
        lastCaptureStatus: "identity_mismatch",
        rawData: "{\"actualMlItemId\":\"MLB999\"}"
      }
    });
    expect(competitorSetUpdate).toHaveBeenCalledWith({
      where: { id: "set-1" },
      data: { status: "stale" }
    });
  });
});
