import { describe, it, expect, vi, beforeEach } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));

import { listBlingProducts, getBlingProductDetail, mapBlingProductToReview } from "@/lib/bling-import";

beforeEach(() => {
  blingFetch.mockReset();
});

describe("listBlingProducts", () => {
  it("pagina ate a pagina incompleta", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: Array.from({ length: 100 }, (_, i) => ({ id: i, codigo: `S${i}` })) } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 100, codigo: "S100" }] } });

    const products = await listBlingProducts("proj1");

    expect(products).toHaveLength(101);
    expect(blingFetch).toHaveBeenCalledTimes(2);
    expect(blingFetch.mock.calls[0][1]).toMatchObject({ query: { pagina: 1, limite: 100 } });
    expect(blingFetch.mock.calls[1][1]).toMatchObject({ query: { pagina: 2, limite: 100 } });
  });

  it("para na primeira pagina se ela ja vier incompleta", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "S1" }] } });
    const products = await listBlingProducts("proj1");
    expect(products).toHaveLength(1);
    expect(blingFetch).toHaveBeenCalledTimes(1);
  });

  it("lanca erro se uma pagina falhar", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 500, body: {} });
    await expect(listBlingProducts("proj1")).rejects.toThrow(/Falha ao listar/);
  });
});

describe("getBlingProductDetail", () => {
  it("retorna o corpo data em sucesso", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 5, codigo: "X" } } });
    const detail = await getBlingProductDetail(5, "proj1");
    expect(detail).toMatchObject({ id: 5, codigo: "X" });
    expect(blingFetch).toHaveBeenCalledWith("/produtos/5", {}, "proj1");
  });

  it("retorna null em falha", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 404, body: {} });
    expect(await getBlingProductDetail(5, "proj1")).toBeNull();
  });
});

describe("mapBlingProductToReview", () => {
  it("mapeia campos basicos do produto", () => {
    const mapped = mapBlingProductToReview({
      id: 123,
      codigo: "SKU1",
      nome: "Produto Teste",
      preco: 99.9,
      precoCusto: 40,
      gtin: "789",
      marca: "MarcaX",
      tributacao: { ncm: "1234.56.78" },
      estoque: { saldoFisicoTotal: 10 }
    });

    expect(mapped).toMatchObject({
      blingProductId: "123",
      sku: "SKU1",
      originalName: "Produto Teste",
      price: 99.9,
      cost: 40,
      gtin: "789",
      ncm: "1234.56.78",
      brand: "MarcaX",
      stock: 10
    });
    expect(mapped.variations).toEqual([]);
  });

  it("custo ausente mapeia cost=undefined (nao 0 nem null)", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N" });
    expect(mapped.cost).toBeUndefined();
  });

  it("nome ausente cai pro codigo, depois pro id", () => {
    expect(mapBlingProductToReview({ id: 1, codigo: "S1" }).originalName).toBe("S1");
    expect(mapBlingProductToReview({ id: 7 }).originalName).toBe("Produto Bling 7");
  });

  it("mapeia variacoes com seu proprio blingProductId e nome combinado", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Camiseta",
      variacoes: [
        { id: 11, codigo: "PAI-P", precoCusto: 20, variacao: { nome: "P" } },
        { id: 12, codigo: "PAI-M", precoCusto: 22, variacao: { nome: "M" } }
      ]
    });

    expect(mapped.variations).toHaveLength(2);
    expect(mapped.variations[0]).toMatchObject({ blingProductId: "11", sku: "PAI-P", originalName: "Camiseta - P", cost: 20 });
    expect(mapped.variations[1]).toMatchObject({ blingProductId: "12", sku: "PAI-M", originalName: "Camiseta - M", cost: 22 });
  });

  it("estoque usa saldoVirtualTotal quando saldoFisicoTotal nao vem", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N", estoque: { saldoVirtualTotal: 5.7 } });
    expect(mapped.stock).toBe(6);
  });
});
