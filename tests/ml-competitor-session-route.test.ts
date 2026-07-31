import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  competitorSetUpdate,
  productFindUnique,
  selectionFindMany,
  selectionUpdateMany,
  transaction
} = vi.hoisted(() => ({
  competitorSetUpdate: vi.fn(),
  productFindUnique: vi.fn(),
  selectionFindMany: vi.fn(),
  selectionUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    productMlCompetitorSet: { update: competitorSetUpdate },
    productMlCompetitorSelection: {
      findMany: selectionFindMany,
      updateMany: selectionUpdateMany
    },
    $transaction: transaction
  }
}));

vi.mock("@/lib/pricing-competitor-set", () => ({
  resolvePricingRoot: vi.fn()
}));

vi.mock("@/lib/auth-token", () => ({
  signToken: vi.fn()
}));

import { POST } from "@/app/api/products/[id]/ml-competitors/session/route";
import { signToken } from "@/lib/auth-token";
import { resolvePricingRoot } from "@/lib/pricing-competitor-set";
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

function request(body?: Record<string, unknown>) {
  return new Request("http://localhost/api/products/child/ml-competitors/session", {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
}

function hashPayload(url: string, key: string) {
  const parsed = new URL(url);
  return JSON.parse(new URLSearchParams(parsed.hash.slice(1)).get(key) || "null");
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  vi.mocked(resolvePricingRoot).mockReset();
  vi.mocked(signToken).mockReset();
  productFindUnique.mockReset();
  selectionFindMany.mockReset();
  competitorSetUpdate.mockReset();
  selectionUpdateMany.mockReset();
  transaction.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as any);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue(child);
  vi.mocked(resolvePricingRoot).mockResolvedValue(root as any);
  vi.mocked(signToken).mockResolvedValue("signed-token");
  selectionFindMany.mockResolvedValue([]);
  competitorSetUpdate.mockResolvedValue({});
  selectionUpdateMany.mockResolvedValue({ count: 0 });
  transaction.mockImplementation(async (operations: unknown[]) => Promise.all(operations));
});

describe("POST /api/products/[id]/ml-competitors/session", () => {
  it("rejeita chamada sem usuario autenticado", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(), { params: Promise.resolve({ id: "child" }) });

    expect(response.status).toBe(401);
    expect(productFindUnique).not.toHaveBeenCalled();
  });

  it("nao cria sessao para produto de projeto sem acesso", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(), { params: Promise.resolve({ id: "child" }) });

    expect(response.status).toBe(404);
    expect(resolvePricingRoot).not.toHaveBeenCalled();
    expect(signToken).not.toHaveBeenCalled();
  });

  it("cria sessao escopada para o produto-pai e monta a busca de selecao", async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: "child" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      rootProductId: "parent",
      flowId: expect.any(String),
      callbackUrl: "http://localhost/api/products/parent/ml-competitors/browser-select?token=signed-token"
    });
    expect(body.searchUrl.startsWith("https://lista.mercadolivre.com.br/Produto%20Pai#tmMlCompetitorInit=")).toBe(true);
    expect(hashPayload(body.searchUrl, "tmMlCompetitorInit")).toEqual({
      rootProductId: "parent",
      flowId: body.flowId,
      productLabel: "Produto Pai",
      callbackUrl: body.callbackUrl
    });
    expect(ensureProjectAccess).toHaveBeenCalledWith(user, child.project);
    expect(resolvePricingRoot).toHaveBeenCalledWith(expect.objectContaining({ id: "child", projectId: "p1" }));
    expect(signToken).toHaveBeenCalledWith({
      scope: "extension_pricing_competitors",
      competitorMode: "select",
      sub: "u1",
      projectId: "p1",
      productReviewId: "parent",
      flowId: body.flowId,
      exp: expect.any(Number)
    });
    const signedPayload = vi.mocked(signToken).mock.calls[0][0];
    expect(signedPayload.exp).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 599);
    expect(signedPayload.exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 600);
  });

  it("monta refresh com todas as selecoes ativas e abre o primeiro permalink", async () => {
    selectionFindMany.mockResolvedValue([
      { id: "s1", competitorSetId: "set-1", mlItemId: "MLB1", permalink: "https://produto.mercadolivre.com.br/MLB-1" },
      { id: "s2", competitorSetId: "set-1", mlItemId: "MLB2", permalink: "https://produto.mercadolivre.com.br/MLB-2" }
    ]);

    const response = await POST(request({ mode: "refresh" }), { params: Promise.resolve({ id: "child" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.searchUrl.startsWith("https://produto.mercadolivre.com.br/MLB-1#tmMlCompetitorRefreshInit=")).toBe(true);
    expect(body.callbackUrl).toBe("http://localhost/api/products/parent/ml-competitors/browser-refresh?token=signed-token");
    expect(hashPayload(body.searchUrl, "tmMlCompetitorRefreshInit")).toEqual({
      rootProductId: "parent",
      flowId: body.flowId,
      productLabel: "Produto Pai",
      callbackUrl: "http://localhost/api/products/parent/ml-competitors/browser-refresh?token=signed-token",
      selections: [
        { mlItemId: "MLB1", permalink: "https://produto.mercadolivre.com.br/MLB-1" },
        { mlItemId: "MLB2", permalink: "https://produto.mercadolivre.com.br/MLB-2" }
      ]
    });
    expect(signToken).toHaveBeenCalledWith(expect.objectContaining({
      scope: "extension_pricing_competitors",
      competitorMode: "refresh",
      productReviewId: "parent",
      flowId: body.flowId
    }));
    expect(selectionFindMany).toHaveBeenCalledWith({
      where: {
        competitorSet: { rootProductReviewId: "parent" },
        isActive: true,
        permalink: { not: null }
      },
      select: { id: true, competitorSetId: true, mlItemId: true, permalink: true },
      orderBy: { selectedAt: "asc" }
    });
    expect(competitorSetUpdate).toHaveBeenCalledWith({
      where: { id: "set-1" },
      data: {
        status: "refreshing",
        refreshFlowId: body.flowId,
        refreshExpectedCount: 2,
        refreshCompletedCount: 0
      }
    });
    expect(selectionUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] } },
      data: { refreshFlowId: body.flowId }
    });
  });

  it("refresh omite permalinks externos ou HTTP e abre o primeiro Mercado Livre HTTPS", async () => {
    selectionFindMany.mockResolvedValue([
      { id: "s1", competitorSetId: "set-1", mlItemId: "MLB1", permalink: "https://mercadolivre.com.br.evil.example/MLB-1" },
      { id: "s2", competitorSetId: "set-1", mlItemId: "MLB2", permalink: "http://produto.mercadolivre.com.br/MLB-2" },
      { id: "s3", competitorSetId: "set-1", mlItemId: "MLB3", permalink: "https://mercadolivre.com.br/MLB-3" },
      { id: "s4", competitorSetId: "set-1", mlItemId: "MLB4", permalink: "https://produto.mercadolivre.com.br/MLB-4" }
    ]);

    const response = await POST(request({ mode: "refresh" }), { params: Promise.resolve({ id: "child" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.searchUrl.startsWith("https://mercadolivre.com.br/MLB-3#tmMlCompetitorRefreshInit=")).toBe(true);
    expect(hashPayload(body.searchUrl, "tmMlCompetitorRefreshInit").selections).toEqual([
      { mlItemId: "MLB3", permalink: "https://mercadolivre.com.br/MLB-3" },
      { mlItemId: "MLB4", permalink: "https://produto.mercadolivre.com.br/MLB-4" }
    ]);
  });
});
