import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { findUnique } } }));

import { getBlingConnectionStatus } from "@/lib/bling-client";

beforeEach(() => {
  findUnique.mockReset();
  delete process.env.BLING_CLIENT_ID;
  delete process.env.BLING_CLIENT_SECRET;
});

describe("getBlingConnectionStatus", () => {
  it("app da empresa disponivel e sem app proprio: mode=company, configured=true, connected=false", async () => {
    findUnique.mockResolvedValue(null);
    process.env.BLING_CLIENT_ID = "e";
    process.env.BLING_CLIENT_SECRET = "s";
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ mode: "company", companyAppAvailable: true, configured: true, connected: false });
  });

  it("app proprio conectado: mode=own, connected=true, accountName exposto", async () => {
    findUnique.mockResolvedValue({
      clientId: "own", clientSecret: "sec", accessToken: "a", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000), scope: "produtos", accountName: "Loja X",
    });
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ mode: "own", connected: true, accountName: "Loja X" });
  });

  it("nada configurado: configured=false", async () => {
    findUnique.mockResolvedValue(null);
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ configured: false, connected: false, companyAppAvailable: false });
  });
});
