import { describe, it, expect, vi, beforeEach } from "vitest";

const { findMany, update, create, refreshOlistTokens } = vi.hoisted(() => ({
  findMany: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  refreshOlistTokens: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { projectOlistApp: { findMany, update }, webhookLog: { create } },
}));
vi.mock("@/lib/olist-client", () => ({ refreshOlistTokens }));

import { GET } from "@/app/api/cron/olist-token-refresh/route";

function req(auth?: string) {
  const headers: Record<string, string> = {};
  if (auth !== undefined) headers.authorization = auth;
  return new Request("http://localhost/api/cron/olist-token-refresh", { headers });
}

beforeEach(() => {
  findMany.mockReset();
  update.mockReset();
  create.mockReset();
  refreshOlistTokens.mockReset();
  create.mockResolvedValue({});
  update.mockResolvedValue({});
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/olist-token-refresh", () => {
  it("503 quando CRON_SECRET nao esta configurado", async () => {
    const res = await GET(req("Bearer x"));
    expect(res.status).toBe(503);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("401 com Bearer errado", async () => {
    process.env.CRON_SECRET = "s3cr3t";
    const res = await GET(req("Bearer errado"));
    expect(res.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("happy path: renova ok e limpa tokens da conexao com invalid_grant", async () => {
    process.env.CRON_SECRET = "s3cr3t";
    findMany.mockResolvedValue([{ projectId: "p1" }, { projectId: "p2" }]);
    refreshOlistTokens.mockImplementation(async (projectId: string) =>
      projectId === "p1" ? { ok: true } : { ok: false, error: "OAuth Olist falhou: invalid_grant" }
    );

    const res = await GET(req("Bearer s3cr3t"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, total: 2, refreshed: 1, failed: 1, expired: ["p2"] });

    // p2 teve os tokens limpos (clientId/secret/accountName preservados).
    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0][0];
    expect(arg.where).toEqual({ projectId: "p2" });
    expect(arg.data).toEqual({ accessToken: null, refreshToken: null, expiresAt: null, refreshTokenExpiresAt: null });

    // Log de auditoria do lote gravado.
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ type: "olist_token_refresh" });
  });
});
