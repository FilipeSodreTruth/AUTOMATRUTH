import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({
  AUTH_TOKEN_VERSION: 1,
  signToken: vi.fn()
}));

const { sourcingItemFindFirst, txItemFindFirst, transaction } = vi.hoisted(() => {
  const txItemFindFirst = vi.fn();
  return {
    sourcingItemFindFirst: vi.fn(),
    txItemFindFirst,
    transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingItem: { findFirst: txItemFindFirst }
    }))
  };
});
vi.mock("@/lib/prisma", () => ({
  prisma: { sourcingItem: { findFirst: sourcingItemFindFirst }, $transaction: transaction }
}));

import { POST } from "@/app/api/opportunities/items/[id]/browser-session/route";
import { signToken } from "@/lib/auth-token";
import { getCurrentProject } from "@/lib/project-context";
import { loadOpportunityProfileConfirmationHash, verifyOpportunityBrowserPrerequisites } from "@/lib/opportunities/browser-prerequisites";
import { getSessionUser, isAdmin } from "@/lib/session";

const profile = { productCode: "6385", garmentType: "legging", features: [] };
const photoHash = "a".repeat(64);
const profileConfirmationHash = "b".repeat(64);
const prerequisiteHash = "ee199ddb0d06af37970a6fb9df31077246cf4b9f6dd71e62d734fa6f77696b81";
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
  batch: { id: "batch-1", projectId: "p1", userId: "u1", studyType: "catalog_opportunity", status: "review" },
  researchQueries: queries,
  evidences: [
    { source: "catalog", evidenceKey: "catalog-photo:item-1", contentHash: photoHash, rawPayload: null },
    {
      source: "catalog",
      evidenceKey: "profile-confirmation:item-1",
      contentHash: profileConfirmationHash,
      rawPayload: JSON.stringify({
        profile,
        queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
        photoEvidenceHash: photoHash,
        profileContentHash: profileConfirmationHash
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
  txItemFindFirst.mockReset().mockResolvedValue(item);
  transaction.mockClear();
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/opportunities/items/:id/browser-session", () => {
  it("carrega a confirmação auditada no servidor sem repassar rawPayload ao componente", async () => {
    const findMany = vi.fn().mockResolvedValue(item.evidences);

    const hash = await loadOpportunityProfileConfirmationHash({
      id: item.id,
      batchId: item.batchId,
      photoStatus: item.photoStatus,
      currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
      profileJson: item.profileJson,
      researchQueries: item.researchQueries
    }, { sourcingEvidence: { findMany } } as never);

    expect(hash).toBe(profileConfirmationHash);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ batchId: item.batchId, itemId: item.id }),
      select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
    }));
  });

  it("recusa completed no preflight e no fence transacional antes de assinar", async () => {
    sourcingItemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...item.batch, status: "completed" } });
    const alreadyCompleted = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    sourcingItemFindFirst.mockResolvedValueOnce(item);
    txItemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...item.batch, status: "completed" } });
    const racedToCompleted = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    expect([alreadyCompleted.status, racedToCompleted.status]).toEqual([409, 409]);
    expect(signToken).not.toHaveBeenCalled();
  });
  it("gera hash canonico independente da ordem das chaves do perfil", () => {
    const reorderedProfile = { features: [], garmentType: "legging", productCode: "6385" };
    const reordered = {
      ...item,
      profileJson: JSON.stringify(reorderedProfile),
      evidences: item.evidences.map((evidence) => evidence.evidenceKey.startsWith("profile-confirmation:")
        ? {
            ...evidence,
            rawPayload: JSON.stringify({
              profile: reorderedProfile,
              queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
              photoEvidenceHash: photoHash,
              profileContentHash: profileConfirmationHash
            })
          }
        : evidence)
    };

    expect(verifyOpportunityBrowserPrerequisites(reordered)?.prerequisiteHash).toBe(prerequisiteHash);
  });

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
      photoEvidenceHash: photoHash,
      profileConfirmationHash,
      prerequisiteHash,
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
      photoEvidenceHash: photoHash,
      profileConfirmationHash,
      prerequisiteHash,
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
    ["confirmacao ligada a outra foto", {
      evidences: item.evidences.map((evidence) => evidence.evidenceKey.startsWith("profile-confirmation:")
        ? { ...evidence, rawPayload: JSON.stringify({
          profile,
          queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
          photoEvidenceHash: "c".repeat(64),
          profileContentHash: profileConfirmationHash
        }) }
        : evidence)
    }],
    ["hash de auditoria divergente", {
      evidences: item.evidences.map((evidence) => evidence.evidenceKey.startsWith("profile-confirmation:")
        ? { ...evidence, rawPayload: JSON.stringify({
          profile,
          queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
          photoEvidenceHash: photoHash,
          profileContentHash: "c".repeat(64)
        }) }
        : evidence)
    }],
    ["duas consultas", { researchQueries: queries.slice(0, 2) }]
  ])("recusa %s antes de assinar o fluxo", async (_label, override) => {
    sourcingItemFindFirst.mockResolvedValue({ ...item, ...override });

    const response = await POST(new Request("http://localhost/session", { method: "POST" }), context());

    expect(response.status).toBe(409);
    expect(signToken).not.toHaveBeenCalled();
  });
});
