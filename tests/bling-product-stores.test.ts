import { beforeEach, describe, expect, it, vi } from "vitest";

const { blingFetch, MockBlingClientError } = vi.hoisted(() => ({
  blingFetch: vi.fn(),
  MockBlingClientError: class BlingClientError extends Error {
    constructor(
      message: string,
      readonly status: number | null,
      readonly retryable: boolean,
      readonly globalUnavailable: boolean
    ) {
      super(message);
      this.name = "BlingClientError";
    }
  }
}));
vi.mock("@/lib/bling-client", () => ({
  blingFetch,
  BlingClientError: MockBlingClientError
}));

import {
  BlingExternalError,
  findBlingProductStore,
  updateBlingProductStorePrice,
  type BlingProductStore
} from "@/lib/bling-product-stores";

const binding: BlingProductStore = {
  id: "501",
  codigo: "SKU-11",
  preco: 89.9,
  precoPromocional: 79.9,
  produto: { id: 11 },
  loja: { id: 22 },
  fornecedorLoja: { id: 21 },
  marcaLoja: { id: 31 },
  categoriasProdutos: [{ id: 41 }, { id: 42 }],
  metadataSomenteLeitura: "nao enviar"
};

beforeEach(() => {
  blingFetch.mockReset();
});

describe("findBlingProductStore", () => {
  it("consulta o produto e a loja exatos e retorna missing sem vinculos", async () => {
    blingFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: { data: [] }
    });

    await expect(findBlingProductStore("project-1", 11, 22))
      .resolves.toEqual({ status: "missing" });
    expect(blingFetch).toHaveBeenCalledWith(
      "/produtos/lojas",
      { query: { idProduto: 11, idLoja: 22 } },
      "project-1"
    );
  });

  it("normaliza o id numerico e retorna found para um unico vinculo", async () => {
    blingFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: { data: [{ ...binding, id: 501 }] }
    });

    await expect(findBlingProductStore("project-1", 11, 22))
      .resolves.toEqual({
        status: "found",
        binding
      });
  });

  it("retorna ambiguous com todos os ids quando ha mais de um vinculo", async () => {
    blingFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        data: [
          { ...binding, id: 501 },
          { ...binding, id: "502", codigo: "SKU-11-B" }
        ]
      }
    });

    await expect(findBlingProductStore("project-1", 11, 22))
      .resolves.toEqual({
        status: "ambiguous",
        ids: ["501", "502"]
      });
  });

  it("nao converte falha HTTP em missing", async () => {
    blingFetch.mockResolvedValue({
      ok: false,
      status: 503,
      body: {}
    });

    await expect(findBlingProductStore("project-1", 11, 22))
      .rejects.toMatchObject({
        name: "BlingExternalError",
        status: 503,
        operation: "find_product_store",
        retryable: true,
        globalUnavailable: true
      });
  });

  it.each([
    [400, false, false],
    [401, false, false],
    [404, false, false],
    [429, true, true],
    [500, true, true]
  ])(
    "classifica HTTP %i com retryable=%s e global=%s",
    async (status, retryable, globalUnavailable) => {
      blingFetch.mockResolvedValue({ ok: false, status, body: {} });

      await expect(findBlingProductStore("project-1", 11, 22))
        .rejects.toMatchObject({
          status,
          operation: "find_product_store",
          retryable,
          globalUnavailable
        });
    }
  );

  it("classifica falha de rede status zero como indisponibilidade global", async () => {
    blingFetch.mockResolvedValue({
      ok: false,
      status: 0,
      body: { error: "network down" }
    });

    await expect(findBlingProductStore("project-1", 11, 22))
      .rejects.toMatchObject({
        status: null,
        retryable: true,
        globalUnavailable: true
      });
  });

  it.each([
    [null, true, true],
    [429, true, true],
    [500, true, true],
    [400, false, false],
    [401, false, false],
    [404, false, false]
  ])(
    "converte exceção pré-Response HTTP %s em erro externo da operação",
    async (status, retryable, globalUnavailable) => {
      blingFetch.mockRejectedValueOnce(new MockBlingClientError(
        "Falha antes da resposta",
        status,
        retryable,
        globalUnavailable
      ));

      await expect(findBlingProductStore("project-1", 11, 22))
        .rejects.toMatchObject({
          name: "BlingExternalError",
          status,
          operation: "find_product_store",
          retryable,
          globalUnavailable
        });
    }
  );
});

describe("listBlingSalesChannels", () => {
  it("filtra localmente canais inativos mesmo que o Bling ignore o filtro", async () => {
    blingFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        data: [
          { id: 1, descricao: "Ativo", tipo: "Marketplace", situacao: 1 },
          { id: 2, descricao: "Inativo", tipo: "Marketplace", situacao: 2 }
        ]
      }
    });

    const { listBlingSalesChannels } = await import(
      "@/lib/bling-product-stores"
    );
    await expect(listBlingSalesChannels("project-1")).resolves.toEqual([
      {
        id: "1",
        descricao: "Ativo",
        tipo: "Marketplace",
        situacao: 1
      }
    ]);
  });
});

describe("updateBlingProductStorePrice", () => {
  it("envia somente campos gravaveis no PUT e confirma com novo GET", async () => {
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 501, categoriasProdutos: [{ id: 41 }, { id: 42 }] } }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: [{
            ...binding,
            id: 501,
            preco: 94.9000001,
            precoPromocional: 0
          }]
        }
      });

    await expect(updateBlingProductStorePrice({
      projectId: "project-1",
      binding,
      approvedPriceCents: 9_490
    })).resolves.toEqual({
      bindingId: "501",
      priceCents: 9_490,
      promotionalPriceCents: 0,
      httpStatus: 200
    });

    expect(blingFetch).toHaveBeenNthCalledWith(
      1,
      "/produtos/lojas/501",
      {
        method: "PUT",
        retry: false,
        auditPayload: {
          operation: "update_product_store",
          bindingId: "501",
          productId: 11,
          storeId: 22
        },
        body: {
          codigo: "SKU-11",
          preco: 94.9,
          precoPromocional: 0,
          produto: { id: 11 },
          loja: { id: 22 },
          fornecedorLoja: { id: 21 },
          marcaLoja: { id: 31 },
          categoriasProdutos: [{ id: 41 }, { id: 42 }]
        }
      },
      "project-1"
    );
    expect(blingFetch).toHaveBeenNthCalledWith(
      2,
      "/produtos/lojas",
      { query: { idProduto: 11, idLoja: 22 } },
      "project-1"
    );
    expect(blingFetch.mock.calls.some(([, options]) => options.method === "POST"))
      .toBe(false);
  });

  it("interrompe sem GET de confirmacao quando o PUT falha", async () => {
    blingFetch.mockResolvedValue({
      ok: false,
      status: 422,
      body: {}
    });

    await expect(updateBlingProductStorePrice({
      projectId: "project-1",
      binding,
      approvedPriceCents: 9_490
    })).rejects.toThrow("Erro ao atualizar vinculo produto-loja do Bling (HTTP 422)");
    expect(blingFetch).toHaveBeenCalledTimes(1);
    expect(blingFetch.mock.calls[0][1].method).toBe("PUT");
  });

  it("tipa falha HTTP de atualização com operação e status", async () => {
    blingFetch.mockResolvedValue({
      ok: false,
      status: 400,
      body: {}
    });

    await expect(updateBlingProductStorePrice({
      projectId: "project-1",
      binding,
      approvedPriceCents: 9_490
    })).rejects.toMatchObject({
      name: "BlingExternalError",
      status: 400,
      operation: "update_product_store",
      retryable: false,
      globalUnavailable: false
    });
  });

  it.each([
    {
      name: "vinculo ausente",
      verificationData: []
    },
    {
      name: "vinculo ambiguo",
      verificationData: [
        { ...binding, preco: 94.9, precoPromocional: 0 },
        { ...binding, id: "502", preco: 94.9, precoPromocional: 0 }
      ]
    },
    {
      name: "vinculo diferente",
      verificationData: [{
        ...binding,
        id: "502",
        preco: 94.9,
        precoPromocional: 0
      }]
    },
    {
      name: "preco normal divergente",
      verificationData: [{ ...binding, preco: 94.89, precoPromocional: 0 }]
    },
    {
      name: "promocao nao zerada",
      verificationData: [{ ...binding, preco: 94.9, precoPromocional: 0.01 }]
    }
  ])("rejeita sucesso sem confirmacao: $name", async ({ verificationData }) => {
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 501 } }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: verificationData }
      });

    await expect(updateBlingProductStorePrice({
      projectId: "project-1",
      binding,
      approvedPriceCents: 9_490
    })).rejects.toMatchObject({
      name: "BlingExternalError",
      status: null,
      operation: "confirm_product_store",
      retryable: false,
      globalUnavailable: false
    });
  });
});

void BlingExternalError;
