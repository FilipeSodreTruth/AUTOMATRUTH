import { beforeEach, describe, expect, it, vi } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));

import {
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
      .rejects.toThrow("Erro ao buscar vinculo produto-loja do Bling (HTTP 503)");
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
      promotionalPriceCents: 0
    });

    expect(blingFetch).toHaveBeenNthCalledWith(
      1,
      "/produtos/lojas/501",
      {
        method: "PUT",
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
    })).rejects.toThrow(/Nao foi possivel confirmar/);
  });
});
