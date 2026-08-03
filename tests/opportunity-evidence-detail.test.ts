import { beforeEach, describe, expect, it, vi } from "vitest";

const { evidenceFindFirst } = vi.hoisted(() => ({ evidenceFindFirst: vi.fn() }));

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { sourcingEvidence: { findFirst: evidenceFindFirst } }
}));

import { GET } from "@/app/api/opportunities/items/[id]/evidence/[evidenceId]/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const capturedAt = new Date("2026-08-02T10:00:00.000Z");
const staleAt = new Date("2026-08-09T10:00:00.000Z");

function context(itemId = "item-1", evidenceId = "evidence-1") {
  return { params: Promise.resolve({ id: itemId, evidenceId }) };
}

function request() {
  return new Request("http://localhost/api/opportunities/items/item-1/evidence/evidence-1");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  evidenceFindFirst.mockResolvedValue({
    source: "ml_official",
    url: "https://api.mercadolibre.com/highlights/MLB/category/MLB123?access_token=never-return",
    rawPayload: JSON.stringify({
      kind: "highlights",
      sourceEndpoint: "/highlights/MLB/category/MLB123",
      availability: "available",
      httpStatus: 200,
      errorCode: null,
      capturedAt: capturedAt.toISOString(),
      staleAt: staleAt.toISOString(),
      refreshPolicy: "next_run",
      rawPayload: {
        id: "MLB123",
        title: "Legging",
        picture: "https://http2.mlstatic.com/D_123.jpg?X-Amz-Signature=never-return#private",
        sold_quantity: 999,
        access_token: "never-return"
      },
      diagnostics: []
    }),
    capturedAt,
    staleAt,
    contentHash: "a".repeat(64)
  });
});

describe("GET /api/opportunities/items/:id/evidence/:evidenceId", () => {
  it("exige sessão, admin e projeto antes de consultar a evidência", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await GET(request(), context())).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await GET(request(), context())).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await GET(request(), context())).status).toBe(400);

    expect(evidenceFindFirst).not.toHaveBeenCalled();
  });

  it("mantém item, evidência, projeto, criador e studyType no mesmo filtro IDOR", async () => {
    evidenceFindFirst.mockResolvedValueOnce(null);

    const response = await GET(request(), context("item-fora", "evidence-fora"));

    expect(response.status).toBe(404);
    expect(evidenceFindFirst).toHaveBeenCalledWith({
      where: {
        id: "evidence-fora",
        itemId: "item-fora",
        batch: {
          projectId: project.id,
          userId: admin.id,
          studyType: "catalog_opportunity",
          items: { some: { id: "item-fora" } }
        },
        item: {
          batch: {
            projectId: project.id,
            userId: admin.id,
            studyType: "catalog_opportunity"
          }
        }
      },
      select: {
        source: true,
        url: true,
        rawPayload: true,
        capturedAt: true,
        staleAt: true,
        contentHash: true
      }
    });
  });

  it("retorna somente o registro oficial persistido, sanitizado, limitado e com URL canônica", async () => {
    const response = await GET(request(), context());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.evidence).toMatchObject({
      source: "ml_official",
      url: "https://api.mercadolibre.com/highlights/MLB/category/MLB123",
      capturedAt: capturedAt.toISOString(),
      staleAt: staleAt.toISOString(),
      contentHash: "a".repeat(64),
      payload: {
        kind: "highlights",
        sourceEndpoint: "/highlights/MLB/category/MLB123",
        rawPayload: {
          id: "MLB123",
          title: "Legging",
          picture: "https://http2.mlstatic.com/D_123.jpg"
        }
      }
    });
    expect(JSON.stringify(body)).not.toMatch(/never-return|access_token|sold_quantity|rawRow|cost/i);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("allowlista somente os cards públicos persistidos", async () => {
    evidenceFindFirst.mockResolvedValueOnce({
      source: "public_page",
      url: "https://lista.mercadolivre.com.br/legging?utm_source=secret#frag",
      rawPayload: JSON.stringify({
        flowId: "flow-1",
        queryIndex: 0,
        queryText: "legging",
        clientCapturedAt: capturedAt.toISOString(),
        rawRow: { Custo: 12 },
        cards: [{
          id: "MLB123",
          permalink: "https://produto.mercadolivre.com.br/MLB-123-legging?tracking=secret",
          title: "Legging",
          price: 99.9,
          position: 1,
          sponsored: null,
          catalogListing: true,
          fullShipping: true,
          freeShipping: true,
          sellerId: "456",
          rawText: "Legging R$ 99,90",
          cost: 12,
          access_token: "never-return"
        }]
      }),
      capturedAt,
      staleAt: null,
      contentHash: "b".repeat(64)
    });

    const response = await GET(request(), context());
    const body = await response.json();

    expect(body.evidence).toMatchObject({
      source: "public_page",
      url: "https://lista.mercadolivre.com.br/legging",
      payload: {
        queryIndex: 0,
        queryText: "legging",
        cards: [{ id: "MLB123", title: "Legging", price: 99.9, position: 1 }]
      }
    });
    expect(body.evidence.payload.cards[0].permalink).toBe(
      "https://produto.mercadolivre.com.br/MLB-123-legging"
    );
    expect(JSON.stringify(body)).not.toMatch(/rawRow|cost|access_token|never-return|tracking/i);
  });

  it("recusa payload persistido acima do limite sem ecoá-lo", async () => {
    evidenceFindFirst.mockResolvedValueOnce({
      source: "ml_official",
      url: "https://api.mercadolibre.com/categories/MLB123",
      rawPayload: JSON.stringify({ rawPayload: { title: "x".repeat(140_000) } }),
      capturedAt,
      staleAt: null,
      contentHash: "c".repeat(64)
    });

    const response = await GET(request(), context());

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      ok: false,
      error: "O payload persistido excede o limite seguro para inspeção."
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
