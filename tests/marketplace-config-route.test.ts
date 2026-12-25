import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch: vi.fn() }));

const {
  projectFindUnique,
  marketplaceConfigFindMany,
  marketplaceConfigFindUnique,
  marketplaceConfigUpsert,
  approvalUpdateMany,
  processingBatchFindFirst,
  processingBatchUpdateMany,
  transaction
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  marketplaceConfigFindMany: vi.fn(),
  marketplaceConfigFindUnique: vi.fn(),
  marketplaceConfigUpsert: vi.fn(),
  approvalUpdateMany: vi.fn(),
  processingBatchFindFirst: vi.fn(),
  processingBatchUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: {
      findMany: marketplaceConfigFindMany,
      findUnique: marketplaceConfigFindUnique,
      upsert: marketplaceConfigUpsert
    },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    blingPricePushBatch: {
      findFirst: processingBatchFindFirst,
      updateMany: processingBatchUpdateMany
    },
    $transaction: transaction
  }
}));

import { GET as getMarketplaceConfigs } from "@/app/api/projects/[id]/marketplace-config/route";
import { PUT as putMarketplaceConfig } from "@/app/api/projects/[id]/marketplace-config/[marketplace]/route";
import { GET as getBlingStores } from "@/app/api/projects/[id]/bling-stores/route";
import { blingFetch } from "@/lib/bling-client";
import { listBlingSalesChannels } from "@/lib/bling-product-stores";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "u1", email: "u@example.com", name: null, role: "operador", theme: null };
const project = { id: "project1", ownerId: "u1" };
const projectContext = { params: Promise.resolve({ id: "project1" }) };

function marketplaceContext(marketplace: string) {
  return { params: Promise.resolve({ id: "project1", marketplace }) };
}

function putRequest(body: unknown) {
  return new Request("http://localhost/api/projects/project1/marketplace-config/shopee", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  projectFindUnique.mockReset();
  marketplaceConfigFindMany.mockReset();
  marketplaceConfigFindUnique.mockReset();
  marketplaceConfigUpsert.mockReset();
  approvalUpdateMany.mockReset();
  processingBatchFindFirst.mockReset();
  processingBatchUpdateMany.mockReset();
  transaction.mockReset();
  vi.mocked(blingFetch).mockReset();
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  marketplaceConfigFindMany.mockResolvedValue([]);
  marketplaceConfigFindUnique.mockResolvedValue(null);
  marketplaceConfigUpsert.mockImplementation(async ({ create }: { create: unknown }) => ({
    id: "config1",
    ...(create as object)
  }));
  approvalUpdateMany.mockResolvedValue({ count: 0 });
  processingBatchFindFirst.mockResolvedValue(null);
  processingBatchUpdateMany.mockResolvedValue({ count: 1 });
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    projectMarketplaceConfig: {
      findUnique: marketplaceConfigFindUnique,
      upsert: marketplaceConfigUpsert
    },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    blingPricePushBatch: {
      findFirst: processingBatchFindFirst,
      updateMany: processingBatchUpdateMany
    }
  }));
  vi.mocked(blingFetch).mockResolvedValue({
    ok: true,
    status: 200,
    body: {
      data: [{ id: 123, descricao: "Shopee", tipo: "Marketplace", situacao: 1 }]
    }
  });
});

describe("rotas de configuracao por marketplace", () => {
  it("retorna 401 sem sessao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await getMarketplaceConfigs(
      new Request("http://localhost/api/projects/project1/marketplace-config"),
      projectContext
    );

    expect(response.status).toBe(401);
    expect(projectFindUnique).not.toHaveBeenCalled();
  });

  it("retorna 403 quando o usuario nao pode acessar o projeto", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await getBlingStores(
      new Request("http://localhost/api/projects/project1/bling-stores"),
      projectContext
    );

    expect(response.status).toBe(403);
    expect(blingFetch).not.toHaveBeenCalled();
  });

  it("lista as configuracoes persistidas do projeto", async () => {
    marketplaceConfigFindMany.mockResolvedValue([
      {
        id: "config1",
        projectId: "project1",
        marketplace: "shopee",
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: "cnpj"
      }
    ]);

    const response = await getMarketplaceConfigs(
      new Request("http://localhost/api/projects/project1/marketplace-config"),
      projectContext
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      configs: [{ marketplace: "shopee", blingStoreId: "123", sellerType: "cnpj" }]
    });
    expect(marketplaceConfigFindMany).toHaveBeenCalledWith({
      where: { projectId: "project1" },
      orderBy: { marketplace: "asc" }
    });
  });

  it("rejeita marketplace desconhecido", async () => {
    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123" }),
      marketplaceContext("amazon")
    );

    expect(response.status).toBe(400);
    expect(marketplaceConfigUpsert).not.toHaveBeenCalled();
  });

  it("rejeita seller type desconhecido", async () => {
    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "mei" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(400);
    expect(marketplaceConfigUpsert).not.toHaveBeenCalled();
  });

  it("exige que o canal informado exista na listagem atual do Bling", async () => {
    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "999", blingStoreName: "Canal inventado", sellerType: "cnpj" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(400);
    expect(marketplaceConfigUpsert).not.toHaveBeenCalled();
  });

  it("salva Shopee por projeto e marketplace com seller type padrao", async () => {
    const response = await putMarketplaceConfig(
      putRequest({ marketplace: "shopee", blingStoreId: "123", blingStoreName: "Shopee" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
    expect(marketplaceConfigUpsert).toHaveBeenCalledWith({
      where: {
        projectId_marketplace: { projectId: "project1", marketplace: "shopee" }
      },
      create: {
        projectId: "project1",
        marketplace: "shopee",
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: "cnpj"
      },
      update: {
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: "cnpj"
      }
    });
    expect(await response.json()).toMatchObject({
      ok: true,
      config: {
        marketplace: "shopee",
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: "cnpj"
      }
    });
  });

  it("invalida aprovacoes approved na mesma transacao quando a configuracao muda", async () => {
    marketplaceConfigFindUnique.mockResolvedValue({
      projectId: "project1",
      marketplace: "shopee",
      blingStoreId: "123",
      blingStoreName: "Shopee",
      sellerType: "cnpj"
    });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(200);
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        projectId: "project1",
        marketplace: "shopee",
        status: "approved"
      },
      data: {
        status: "stale",
        invalidatedAt: expect.any(Date)
      }
    });
  });

  it("barrier ordem batch-primeiro: retorna 409 sem salvar enquanto processing", async () => {
    processingBatchFindFirst.mockResolvedValue({
      id: "batch-processing",
      status: "processing",
      updatedAt: new Date()
    });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(409);
    expect(marketplaceConfigUpsert).not.toHaveBeenCalled();
    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(processingBatchUpdateMany).not.toHaveBeenCalled();
  });

  it("finaliza processing stale antes de permitir alteração da configuração", async () => {
    const staleAt = new Date(Date.now() - 10 * 60 * 1000);
    processingBatchFindFirst
      .mockResolvedValueOnce({
        id: "batch-stale",
        status: "processing",
        updatedAt: staleAt
      })
      .mockResolvedValueOnce(null);

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(200);
    expect(processingBatchUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "batch-stale",
        status: "processing",
        updatedAt: staleAt
      },
      data: {
        status: "failed",
        confirmedAt: expect.any(Date)
      }
    });
    expect(processingBatchUpdateMany.mock.invocationCallOrder[0])
      .toBeLessThan(marketplaceConfigUpsert.mock.invocationCallOrder[0]);
  });

  it("não salva configuração se um heartbeat vencer o CAS do stale", async () => {
    processingBatchFindFirst.mockResolvedValue({
      id: "batch-stale",
      status: "processing",
      updatedAt: new Date(Date.now() - 10 * 60 * 1000)
    });
    processingBatchUpdateMany.mockResolvedValue({ count: 0 });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(409);
    expect(marketplaceConfigUpsert).not.toHaveBeenCalled();
  });

  it("nao invalida aprovacoes quando a configuracao efetiva permanece igual", async () => {
    marketplaceConfigFindUnique.mockResolvedValue({
      projectId: "project1",
      marketplace: "shopee",
      blingStoreId: "123",
      blingStoreName: "Shopee",
      sellerType: "cnpj"
    });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cnpj" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(200);
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });

  it("mapeia P2034 da mudanca de configuracao para 409", async () => {
    transaction.mockRejectedValue({
      code: "P2034",
      message: "Transaction failed due to a write conflict"
    });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("dados mudaram")
    });
  });

  it("nao confirma configuracao quando a corrida e detectada no commit", async () => {
    transaction.mockImplementationOnce(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>
    ) => {
      await callback({
        blingPricePushBatch: {
          findFirst: processingBatchFindFirst,
          updateMany: processingBatchUpdateMany
        },
        projectMarketplaceConfig: {
          findUnique: marketplaceConfigFindUnique,
          upsert: marketplaceConfigUpsert
        },
        marketplacePriceApproval: { updateMany: approvalUpdateMany }
      });
      throw {
        code: "P2034",
        message: "Serializable transaction failed at commit"
      };
    });

    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: "123", sellerType: "cpf_over_450" }),
      marketplaceContext("shopee")
    );

    expect(marketplaceConfigUpsert).toHaveBeenCalledTimes(1);
    expect(approvalUpdateMany).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("dados mudaram")
    });
  });

  it("sempre salva seller type nulo para Mercado Livre sem validar um tipo recebido", async () => {
    const response = await putMarketplaceConfig(
      putRequest({ blingStoreId: 123, sellerType: "tipo_ignorado" }),
      marketplaceContext("mercado_livre")
    );

    expect(response.status).toBe(200);
    expect(marketplaceConfigUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ marketplace: "mercado_livre", sellerType: null }),
      update: expect.objectContaining({ sellerType: null })
    }));
  });

  it("salva TikTok Shop por projeto e marketplace com seller type nulo", async () => {
    const tiktokRequest = new Request("http://localhost/api/projects/project1/marketplace-config/tiktok", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blingStoreId: "123", blingStoreName: "Shopee" })
    });

    const response = await putMarketplaceConfig(
      tiktokRequest,
      marketplaceContext("tiktok")
    );

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
    expect(marketplaceConfigUpsert).toHaveBeenCalledWith({
      where: {
        projectId_marketplace: { projectId: "project1", marketplace: "tiktok" }
      },
      create: {
        projectId: "project1",
        marketplace: "tiktok",
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: null
      },
      update: {
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: null
      }
    });
    expect(await response.json()).toMatchObject({
      ok: true,
      config: {
        marketplace: "tiktok",
        blingStoreId: "123",
        blingStoreName: "Shopee",
        sellerType: null
      }
    });
  });
});

describe("listBlingSalesChannels", () => {
  it("pagina canais ativos em lotes de 100 e normaliza IDs como string", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      descricao: `Canal ${index + 1}`,
      tipo: "Marketplace",
      situacao: 1 as const
    }));
    vi.mocked(blingFetch)
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: firstPage } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 101, descricao: "Canal 101", tipo: "Marketplace", situacao: 1 }] }
      });

    const channels = await listBlingSalesChannels("project1");

    expect(channels).toHaveLength(101);
    expect(channels[0]).toEqual({
      id: "1",
      descricao: "Canal 1",
      tipo: "Marketplace",
      situacao: 1
    });
    expect(blingFetch).toHaveBeenNthCalledWith(
      1,
      "/canais-venda",
      { query: { pagina: 1, limite: 100, situacao: 1 } },
      "project1"
    );
    expect(blingFetch).toHaveBeenNthCalledWith(
      2,
      "/canais-venda",
      { query: { pagina: 2, limite: 100, situacao: 1 } },
      "project1"
    );
  });

  it("lanca erro com status HTTP quando o Bling falha", async () => {
    vi.mocked(blingFetch).mockResolvedValue({ ok: false, status: 503, body: {} });

    await expect(listBlingSalesChannels("project1"))
      .rejects.toThrow("Erro ao listar lojas do Bling (HTTP 503)");
  });

  it("expoe os canais do Bling pela rota do projeto", async () => {
    const response = await getBlingStores(
      new Request("http://localhost/api/projects/project1/bling-stores"),
      projectContext
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      stores: [{ id: "123", descricao: "Shopee", tipo: "Marketplace", situacao: 1 }]
    });
  });
});
