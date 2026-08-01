import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({
  AUTH_TOKEN_VERSION: 1,
  signToken: vi.fn()
}));

const { sourcingItemFindFirst } = vi.hoisted(() => ({ sourcingItemFindFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { sourcingItem: { findFirst: sourcingItemFindFirst } }
}));

import { POST } from "@/app/api/opportunities/items/[id]/browser-session/route";
import { signToken } from "@/lib/auth-token";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const profile = { productCode: "6385", garmentType: "legging", features: [] };
const photoHash = "a".repeat(64);
const queries = [
  { id: "q1", queryText: "legging feminina", purpose: "tipo_publico", createdAt: new Date("2026-08-01T10:00:00Z") },
  { id: "q2", queryText: "legging suplex", purpose: "tecido_linha", createdAt: new Date("2026-08-01T10:01:00Z") },
  { id: "q3", queryText: "legging academia", purpose: "segmento_diferencial", createdAt: new Date("2026-08-01T10:02:00Z") }
];
const admin = { id: "u1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const project = { id: "p1", ownerId: "u1" };
const item = {
  id: "item-1",
  batchId: "batch-1",
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: photoHash,
  profileJson: JSON.stringify(profile),
  batch: { id: "batch-1", projectId: "p1", userId: "u1", studyType: "catalog_opportunity" },
  researchQueries: queries,
  evidences: [
    { source: "catalog", evidenceKey: "catalog-photo:item-1", contentHash: photoHash, rawPayload: null },
    {
      source: "catalog",
      evidenceKey: "profile-confirmation:item-1",
      contentHash: "b".repeat(64),
      rawPayload: JSON.stringify({
        profile,
        queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
        photoEvidenceHash: photoHash
      })
    }
  ]
};

function context(id = "item-1") {
  return { params: Promise.resolve({ id }) };
}

function fragmentState(searchUrl: string) {
  const url = new URL(searchUrl);
  return JSON.parse(new URLSearchParams(url.hash.slice(1)).get("tmOpportunityInit") || "null");
}

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", "https://app.example/base-ignored");
  vi.mocked(getSessionUser).mockReset().mockResolvedValue(admin as any);
  vi.mocked(isAdmin).mockReset().mockReturnValue(true);
  vi.mocked(getCurrentProject).mockReset().mockResolvedValue(project as any);
  vi.mocked(signToken).mockReset().mockResolvedValue("signed-secret");
  sourcingItemFindFirst.mockReset().mockResolvedValue(item);
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/opportunities/items/:id/browser-session", () => {
  it("cria fluxo curto ligado ao criador, projeto, item e lote sem segredo na querystring", async () => {
    const response = await POST(new Request("https://evil.example/api/opportunities/items/item-1/browser-session", {
      method: "POST",
      headers: { host: "attacker.example", "x-forwarded-host": "attacker.example" }
    }), context());
    const body = await response.json();
    const search = new URL(body.searchUrl);
    const state = fragmentState(body.searchUrl);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      flowId: expect.any(String),
      callbackUrl: "https://app.example/api/opportunities/items/item-1/browser-capture",
      queryCount: 3
    });
    expect(search.origin).toBe("https://lista.mercadolivre.com.br");
    expect(search.search).toBe("");
    expect(state).toEqual({
      token: "signed-secret",
      flowId: body.flowId,
      itemId: "item-1",
      batchId: "batch-1",
      projectId: "p1",
      userId: "u1",
      callbackUrl: body.callbackUrl,
      expiresAt: expect.any(Number),
      queries: queries.map((query, index) => ({ index, text: query.queryText }))
    });
    expect(body.callbackUrl).not.toContain("signed-secret");
    expect(new URL(body.callbackUrl).search).toBe("");
    expect(signToken).toHaveBeenCalledWith({
      scope: "extension_opportunity_research",
      version: 1,
      sub: "u1",
      projectId: "p1",
      batchId: "batch-1",
      itemId: "item-1",
      flowId: body.flowId,
      exp: expect.any(Number)
    });
    const expiration = vi.mocked(signToken).mock.calls[0][0].exp;
    expect(expiration).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 299);
    expect(expiration).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 300);
  });

  it("exige administrador, projeto atual, criador e item exato do estudo", async () => {
    vi.mocked(isAdmin).mockReturnValue(false);
    const nonAdmin = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    vi.mocked(isAdmin).mockReturnValue(true);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const noProject = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    vi.mocked(getCurrentProject).mockResolvedValue(project as any);
    sourcingItemFindFirst.mockResolvedValue(null);
    const wrongItem = await POST(new Request("http://localhost/session", { method: "POST" }), context("other"));

    expect([nonAdmin.status, noProject.status, wrongItem.status]).toEqual([403, 400, 404]);
    expect(signToken).not.toHaveBeenCalled();
  });

  it.each([
    ["foto pendente", { photoStatus: "pending" }],
    ["foto historica", { currentPhotoEvidenceHash: "c".repeat(64) }],
    ["perfil historico", { profileJson: JSON.stringify({ ...profile, productCode: "old" }) }],
    ["duas consultas", { researchQueries: queries.slice(0, 2) }]
  ])("recusa %s antes de assinar o fluxo", async (_label, override) => {
    sourcingItemFindFirst.mockResolvedValue({ ...item, ...override });

    const response = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    expect(response.status).toBe(409);
    expect(signToken).not.toHaveBeenCalled();
  });
});
