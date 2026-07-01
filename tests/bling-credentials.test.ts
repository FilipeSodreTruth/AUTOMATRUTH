import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { findUnique } } }));

import { getBlingCredentials } from "@/lib/bling-client";

beforeEach(() => {
  findUnique.mockReset();
  delete process.env.BLING_CLIENT_ID;
  delete process.env.BLING_CLIENT_SECRET;
});

describe("getBlingCredentials", () => {
  it("usa o app PROPRIO quando clientId e secret estao preenchidos", async () => {
    findUnique.mockResolvedValue({ clientId: "own-id", clientSecret: "own-secret" });
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "own-id", clientSecret: "own-secret" });
  });

  it("usa o app da EMPRESA (env) quando o projeto nao tem app proprio", async () => {
    findUnique.mockResolvedValue(null);
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "empresa-id", clientSecret: "empresa-secret" });
  });

  it("usa a EMPRESA quando a linha existe mas sem clientId/secret (so tokens)", async () => {
    findUnique.mockResolvedValue({ clientId: null, clientSecret: null, accessToken: "t" });
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "empresa-id", clientSecret: "empresa-secret" });
  });

  it("erro quando nao ha app proprio NEM app da empresa", async () => {
    findUnique.mockResolvedValue(null);
    await expect(getBlingCredentials("p")).rejects.toThrow(/App Bling da empresa/);
  });
});
