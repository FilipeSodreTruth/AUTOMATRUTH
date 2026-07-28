import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique, upsert, webhookLogCreate } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  webhookLogCreate: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    projectBlingApp: { findUnique, upsert },
    webhookLog: { create: webhookLogCreate }
  }
}));

import {
  BlingClientError,
  blingFetch,
  saveBlingTokens
} from "@/lib/bling-client";

beforeEach(() => {
  findUnique.mockReset();
  upsert.mockReset();
  webhookLogCreate.mockReset();
  vi.unstubAllGlobals();
});

describe("blingFetch para escrita incerta", () => {
  const connectedApp = {
    projectId: "project-write",
    accessToken: "access-token",
    refreshToken: "refresh-token",
    expiresAt: new Date("2099-01-01T00:00:00.000Z")
  };

  it.each([
    ["rede", () => Promise.reject(new TypeError("network down"))],
    ["429", () => Promise.resolve(new Response("{}", { status: 429 }))],
    ["5xx", () => Promise.resolve(new Response("{}", { status: 503 }))]
  ])("faz exatamente uma tentativa de PUT em falha incerta: %s", async (
    _case,
    response
  ) => {
    findUnique.mockResolvedValue(connectedApp);
    const fetchMock = vi.fn().mockImplementation(response);
    vi.stubGlobal("fetch", fetchMock);

    await blingFetch(
      "/produtos/lojas/501",
      {
        method: "PUT",
        body: { preco: 94.9, precoPromocional: 0, segredo: "nao-logar" },
        retry: false,
        auditPayload: {
          operation: "update_product_store",
          bindingId: "501",
          productId: 11,
          storeId: 22
        }
      },
      "project-write"
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(webhookLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        payload: JSON.stringify({
          operation: "update_product_store",
          bindingId: "501",
          productId: 11,
          storeId: 22
        })
      })
    });
    expect(webhookLogCreate.mock.calls[0][0].data.payload)
      .not.toContain("segredo");
  });
});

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

describe("refresh OAuth antes da resposta da API", () => {
  function expiredApp() {
    return {
      projectId: "project-refresh",
      clientId: "client-id",
      clientSecret: "client-secret",
      accessToken: "expired",
      refreshToken: "refresh-token",
      expiresAt: new Date("2026-07-28T10:00:00.000Z")
    };
  }

  it("tipa falha de rede no refresh como indisponibilidade global retryable", async () => {
    findUnique.mockResolvedValue(expiredApp());
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(
      new TypeError("network down")
    ));

    await expect(blingFetch(
      "/produtos/lojas",
      { query: { idProduto: 11, idLoja: 22 } },
      "project-refresh-network"
    )).rejects.toMatchObject({
      name: "BlingClientError",
      status: null,
      retryable: true,
      globalUnavailable: true
    });
  });

  it.each([
    [500, true, true],
    [429, true, true],
    [400, false, false],
    [401, false, false],
    [404, false, false]
  ])(
    "classifica refresh OAuth HTTP %i sem transformar erro do cliente em outage",
    async (status, retryable, globalUnavailable) => {
      findUnique.mockResolvedValue(expiredApp());
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
        JSON.stringify({ error: "oauth_error" }),
        {
          status,
          headers: { "content-type": "application/json" }
        }
      )));

      await expect(blingFetch(
        "/produtos/lojas",
        { query: { idProduto: 11, idLoja: 22 } },
        `project-refresh-${status}`
      )).rejects.toMatchObject({
        name: "BlingClientError",
        status,
        retryable,
        globalUnavailable
      });
    }
  );
});

void BlingClientError;
