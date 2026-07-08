import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectOlistApp: { findUnique } } }));

import { getOlistConnectionStatus } from "@/lib/olist-client";

beforeEach(() => findUnique.mockReset());

describe("getOlistConnectionStatus", () => {
  it("desconectado (sem linha): configured=false, connected=false", async () => {
    findUnique.mockResolvedValue(null);
    const st = await getOlistConnectionStatus("p");
    expect(st).toMatchObject({ configured: false, connected: false, refreshExpired: false });
  });

  it("configurado sem tokens: configured=true, connected=false", async () => {
    findUnique.mockResolvedValue({ clientId: "id", clientSecret: "sec" });
    const st = await getOlistConnectionStatus("p");
    expect(st).toMatchObject({ configured: true, connected: false });
  });

  it("conectado: connected=true, accountName exposto", async () => {
    findUnique.mockResolvedValue({
      clientId: "id", clientSecret: "sec",
      accessToken: "a", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000),
      refreshTokenExpiresAt: new Date(Date.now() + 86400_000),
      accountName: "Loja Tiny", scope: "openid",
    });
    const st = await getOlistConnectionStatus("p");
    expect(st).toMatchObject({ configured: true, connected: true, refreshExpired: false, accountName: "Loja Tiny" });
  });

  it("refresh expirado: refreshExpired=true e connected=false", async () => {
    findUnique.mockResolvedValue({
      clientId: "id", clientSecret: "sec",
      accessToken: "a", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000),
      refreshTokenExpiresAt: new Date(Date.now() - 1000),
    });
    const st = await getOlistConnectionStatus("p");
    expect(st).toMatchObject({ configured: true, connected: false, refreshExpired: true });
  });
});
