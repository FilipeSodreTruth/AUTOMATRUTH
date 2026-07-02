import { describe, it, expect, vi, beforeEach } from "vitest";

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { upsert } } }));

import { saveBlingTokens } from "@/lib/bling-client";

beforeEach(() => upsert.mockReset());

describe("saveBlingTokens (upsert)", () => {
  it("chama upsert com create e update contendo os tokens", async () => {
    upsert.mockResolvedValue({});
    await saveBlingTokens("proj-1", {
      access_token: "acc", refresh_token: "ref", expires_in: 21600, scope: "produtos",
    });
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ projectId: "proj-1" });
    expect(arg.create).toMatchObject({ projectId: "proj-1", accessToken: "acc", refreshToken: "ref", scope: "produtos" });
    expect(arg.update).toMatchObject({ accessToken: "acc", refreshToken: "ref", scope: "produtos" });
    // create NAO deve setar clientId/secret (conexao via app da empresa nasce com eles nulos)
    expect(arg.create.clientId).toBeUndefined();
  });
});
