import { describe, it, expect, vi, beforeEach } from "vitest";

const { upsert, findUnique } = vi.hoisted(() => ({ upsert: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectOlistApp: { upsert, findUnique } } }));

import { saveOlistTokens, getOlistAccessToken } from "@/lib/olist-client";

beforeEach(() => {
  upsert.mockReset();
  findUnique.mockReset();
});

describe("saveOlistTokens (upsert + rotacao)", () => {
  it("persiste access/refresh/expiresAt e refreshTokenExpiresAt ~ now + 86340s", async () => {
    upsert.mockResolvedValue({});
    const before = Date.now();
    await saveOlistTokens("proj-1", {
      access_token: "acc", refresh_token: "ref", expires_in: 14400, scope: "openid",
    });
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ projectId: "proj-1" });
    expect(arg.create).toMatchObject({ projectId: "proj-1", accessToken: "acc", refreshToken: "ref", scope: "openid" });
    expect(arg.update).toMatchObject({ accessToken: "acc", refreshToken: "ref", scope: "openid" });
    // Default de refresh: 86400s - 60s de margem = 86340s a partir de agora.
    const rte: Date = arg.create.refreshTokenExpiresAt;
    const expected = before + 86340 * 1000;
    expect(Math.abs(rte.getTime() - expected)).toBeLessThan(5000);
    // Access ~4h (14400s - 60s).
    const exp: Date = arg.create.expiresAt;
    expect(Math.abs(exp.getTime() - (before + 14340 * 1000))).toBeLessThan(5000);
  });

  it("rotacao: dois saves consecutivos levam o novo refresh token no segundo upsert", async () => {
    upsert.mockResolvedValue({});
    await saveOlistTokens("proj-1", { access_token: "a1", refresh_token: "r1", expires_in: 14400 });
    await saveOlistTokens("proj-1", { access_token: "a2", refresh_token: "r2", expires_in: 14400 });
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[1][0].update.refreshToken).toBe("r2");
    expect(upsert.mock.calls[1][0].update.accessToken).toBe("a2");
  });
});

describe("getOlistAccessToken", () => {
  it("lanca 'Conexao Olist expirada' quando refreshTokenExpiresAt passou", async () => {
    findUnique.mockResolvedValue({
      accessToken: "a", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000),
      refreshTokenExpiresAt: new Date(Date.now() - 1000),
    });
    await expect(getOlistAccessToken("p")).rejects.toThrow(/Conexao Olist expirada/);
  });

  it("retorna o accessToken direto quando expiresAt esta longe (sem refresh)", async () => {
    findUnique.mockResolvedValue({
      accessToken: "token-vivo", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000),
      refreshTokenExpiresAt: new Date(Date.now() + 86400_000),
    });
    expect(await getOlistAccessToken("p")).toBe("token-vivo");
  });
});
