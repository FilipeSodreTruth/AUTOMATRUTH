import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { productFindUnique, userFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  userFindUnique: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    user: { findUnique: userFindUnique }
  }
}));

vi.mock("@/lib/auth-token", () => ({
  SESSION_COOKIE: "automatruth_session",
  verifyToken: vi.fn()
}));

vi.mock("@/lib/pricing-competitor-set", () => ({
  upsertCuratedCompetitorSelections: vi.fn()
}));

import { POST } from "@/app/api/products/[id]/ml-competitors/browser-select/route";
import { verifyToken } from "@/lib/auth-token";
import { upsertCuratedCompetitorSelections } from "@/lib/pricing-competitor-set";
import { ensureProjectAccess } from "@/lib/project-context";
import { middleware } from "@/middleware";

const future = Math.floor(Date.now() / 1000) + 600;
const scopedToken = {
  scope: "extension_pricing_competitors",
  competitorMode: "select",
  sub: "u1",
  projectId: "p1",
  productReviewId: "parent",
  flowId: "f1",
  exp: future
};
const user = { id: "u1", email: "u@x", name: null, role: "operador", theme: null };
const product = {
  id: "parent",
  projectId: "p1",
  relationType: "product",
  project: { id: "p1", ownerId: "u1" }
};
const context = { params: Promise.resolve({ id: "parent" }) };

function request(body: Record<string, unknown>, token = "scoped-token") {
  return new Request(`http://localhost/api/products/parent/ml-competitors/browser-select?token=${token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(verifyToken).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  vi.mocked(upsertCuratedCompetitorSelections).mockReset();
  productFindUnique.mockReset();
  userFindUnique.mockReset();

  vi.mocked(verifyToken).mockResolvedValue(scopedToken as any);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue(product);
  userFindUnique.mockResolvedValue(user);
  vi.mocked(upsertCuratedCompetitorSelections).mockResolvedValue([]);
});

describe("middleware da extensao de concorrentes", () => {
  it("nao aceita o novo scope nas rotas antigas da extensao", async () => {
    const rejected = await middleware(new NextRequest(
      "http://localhost/api/pricing/competitors/browser-search?token=scoped-token"
    ));

    vi.mocked(verifyToken).mockResolvedValue({ scope: "extension", exp: future });
    const allowed = await middleware(new NextRequest(
      "http://localhost/api/pricing/competitors/browser-search?token=old-token"
    ));

    expect(rejected.status).toBe(401);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
  });

  it("aceita somente o novo scope no callback dinamico de concorrentes", async () => {
    const allowed = await middleware(new NextRequest(
      "http://localhost/api/products/parent/ml-competitors/browser-select?token=scoped-token"
    ));

    vi.mocked(verifyToken).mockResolvedValue({ scope: "extension", exp: future });
    const rejected = await middleware(new NextRequest(
      "http://localhost/api/products/parent/ml-competitors/browser-select?token=old-token"
    ));

    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
    expect(rejected.status).toBe(401);
  });

  it("aceita somente o novo scope no callback dinamico de refresh", async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...scopedToken, competitorMode: "refresh" } as any);
    const allowed = await middleware(new NextRequest(
      "http://localhost/api/products/parent/ml-competitors/browser-refresh?token=scoped-token"
    ));

    vi.mocked(verifyToken).mockResolvedValue(scopedToken as any);
    const rejected = await middleware(new NextRequest(
      "http://localhost/api/products/parent/ml-competitors/browser-refresh?token=select-token"
    ));

    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
    expect(rejected.status).toBe(401);
  });
});

describe("POST /api/products/[id]/ml-competitors/browser-select", () => {
  it("rejeita token ausente, invalido ou de outro scope", async () => {
    vi.mocked(verifyToken).mockResolvedValue({ scope: "extension", exp: future });

    const response = await POST(request({ flowId: "f1", selections: [] }, "old-token"), context);

    expect(response.status).toBe(401);
    expect(productFindUnique).not.toHaveBeenCalled();
  });

  it("rejeita token de refresh no callback de selecao", async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...scopedToken, competitorMode: "refresh" } as any);

    const response = await POST(request({ flowId: "f1", selections: [] }, "refresh-token"), context);

    expect(response.status).toBe(401);
    expect(productFindUnique).not.toHaveBeenCalled();
    expect(upsertCuratedCompetitorSelections).not.toHaveBeenCalled();
  });

  it.each([
    ["produto da URL", { ...scopedToken, productReviewId: "other" }, "f1"],
    ["flowId do corpo", scopedToken, "f2"]
  ])("rejeita divergencia no %s", async (_label, tokenPayload, flowId) => {
    vi.mocked(verifyToken).mockResolvedValue(tokenPayload as any);

    const response = await POST(request({ flowId, selections: [] }), context);

    expect(response.status).toBe(403);
    expect(upsertCuratedCompetitorSelections).not.toHaveBeenCalled();
  });

  it("revalida usuario, projeto, acesso e produto-raiz no banco", async () => {
    productFindUnique.mockResolvedValue({ ...product, projectId: "p2" });

    const wrongProject = await POST(request({ flowId: "f1", selections: [] }), context);

    productFindUnique.mockResolvedValue({ ...product, relationType: "variation" });
    const variation = await POST(request({ flowId: "f1", selections: [] }), context);

    productFindUnique.mockResolvedValue(product);
    userFindUnique.mockResolvedValue(null);
    const missingUser = await POST(request({ flowId: "f1", selections: [] }), context);

    userFindUnique.mockResolvedValue(user);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    const denied = await POST(request({ flowId: "f1", selections: [] }), context);

    expect([wrongProject.status, variation.status, missingUser.status, denied.status]).toEqual([403, 403, 403, 403]);
    expect(upsertCuratedCompetitorSelections).not.toHaveBeenCalled();
  });

  it("normaliza, deduplica e persiste somente cards com id MLB e permalink", async () => {
    const validCard = {
      id: "mlb1",
      seller: { id: 99 },
      catalog_product_id: "MLB-PRODUCT-1",
      title: " Produto A ",
      permalink: " https://produto.mercadolivre.com.br/MLB-1 ",
      secure_thumbnail: " https://http2.mlstatic.com/a.jpg ",
      price: "123.45",
      attributes: [{ id: "BRAND", value_name: "Marca" }]
    };

    const response = await POST(request({
      flowId: "f1",
      selections: [
        validCard,
        { ...validCard, title: "duplicado" },
        { title: "sem id", permalink: "https://x" },
        { id: "INVALID1", title: "id invalido", permalink: "https://x" },
        { id: "MLB2", title: "sem link" }
      ]
    }), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, imported: 1, rootProductId: "parent" });
    expect(upsertCuratedCompetitorSelections).toHaveBeenCalledWith({
      rootProductId: "parent",
      actor: { id: "u1", email: "u@x" },
      flowId: "f1",
      selections: [{
        mlItemId: "MLB1",
        sellerId: "99",
        catalogProductId: "MLB-PRODUCT-1",
        title: "Produto A",
        permalink: "https://produto.mercadolivre.com.br/MLB-1",
        imageUrl: "https://http2.mlstatic.com/a.jpg",
        price: 123.45,
        attributes: JSON.stringify([{ id: "BRAND", value_name: "Marca" }]),
        rawData: JSON.stringify(validCard)
      }]
    });
  });

  it("rejeita permalink HTTPS externo e permalink HTTP do Mercado Livre", async () => {
    const response = await POST(request({
      flowId: "f1",
      selections: [
        { id: "MLB1", permalink: "https://mercadolivre.com.br.evil.example/MLB-1" },
        { id: "MLB2", permalink: "http://produto.mercadolivre.com.br/MLB-2" }
      ]
    }), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, imported: 0, rootProductId: "parent" });
    expect(upsertCuratedCompetitorSelections).toHaveBeenCalledWith(expect.objectContaining({
      selections: []
    }));
  });

  it("rejeita URL de catalogo sem item real e aceita o item vindo de metadata", async () => {
    const catalogPermalink = "https://www.mercadolivre.com.br/p/MLB123456";
    const response = await POST(request({
      flowId: "f1",
      selections: [
        { id: "MLB123456", permalink: catalogPermalink },
        { id: "MLB999", item_id: "MLB789", permalink: catalogPermalink }
      ]
    }), context);
    const persisted = vi.mocked(upsertCuratedCompetitorSelections).mock.calls[0][0].selections;

    expect(response.status).toBe(200);
    expect(persisted).toEqual([
      expect.objectContaining({ mlItemId: "MLB789", permalink: catalogPermalink })
    ]);
  });

  it("limita cada callback aos primeiros 30 ids MLB validos", async () => {
    const selections = Array.from({ length: 32 }, (_value, index) => ({
      id: `MLB${index + 1}`,
      permalink: `https://produto.mercadolivre.com.br/MLB-${index + 1}`
    }));

    const response = await POST(request({ flowId: "f1", selections }), context);
    const persisted = vi.mocked(upsertCuratedCompetitorSelections).mock.calls[0][0].selections;

    expect(response.status).toBe(200);
    expect(persisted).toHaveLength(30);
    expect(persisted[0].mlItemId).toBe("MLB1");
    expect(persisted[29].mlItemId).toBe("MLB30");
  });
});
