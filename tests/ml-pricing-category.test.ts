import { beforeEach, describe, expect, it, vi } from "vitest";

const { meliFetch } = vi.hoisted(() => ({
  meliFetch: vi.fn(),
}));

vi.mock("@/lib/meli-client", () => ({ meliFetch }));

import {
  isConfirmedMlPricingCategory,
  parseMlCategorySuggestions,
  resolveMlPricingCategory,
} from "@/lib/ml-pricing-category";

describe("isConfirmedMlPricingCategory", () => {
  it.each([
    ["confirmed_listing", true],
    ["confirmed_catalog", true],
    ["confirmed_manual", true],
    ["suggested", false],
    ["missing", false],
    [null, false],
  ])("classifica confiança %s", (status, expected) => {
    expect(isConfirmedMlPricingCategory(status)).toBe(expected);
  });
});

describe("parseMlCategorySuggestions", () => {
  it.each([null, undefined, "", "{", "{}", "null"])(
    "normaliza JSON ausente ou malformado %s para lista vazia",
    (value) => {
      expect(parseMlCategorySuggestions(value)).toEqual([]);
    }
  );

  it("remove IDs vazios, invalidos e duplicados, limita a tres e normaliza textos", () => {
    const value = JSON.stringify([
      {
        categoryId: " MLB123 ",
        categoryName: " Celulares ",
        domainId: " MLB-CELLPHONES ",
        domainName: " Telefonia ",
      },
      {
        categoryId: "MLB123",
        categoryName: "Duplicada",
        domainId: null,
        domainName: null,
      },
      {
        categoryId: "   ",
        categoryName: "Vazia",
        domainId: null,
        domainName: null,
      },
      {
        categoryId: "MLA456",
        categoryName: "Outro site",
        domainId: null,
        domainName: null,
      },
      {
        categoryId: "MLB456",
        categoryName: " Acessorios ",
        domainId: " ",
        domainName: undefined,
      },
      {
        categoryId: "MLB789",
        categoryName: " Informatica ",
        domainId: null,
        domainName: " Computadores ",
      },
      {
        categoryId: "MLB999",
        categoryName: "Nao deve entrar",
        domainId: null,
        domainName: null,
      },
    ]);

    expect(parseMlCategorySuggestions(value)).toEqual([
      {
        categoryId: "MLB123",
        categoryName: "Celulares",
        categoryPath: [],
        domainId: "MLB-CELLPHONES",
        domainName: "Telefonia",
      },
      {
        categoryId: "MLB456",
        categoryName: "Acessorios",
        categoryPath: [],
        domainId: null,
        domainName: null,
      },
      {
        categoryId: "MLB789",
        categoryName: "Informatica",
        categoryPath: [],
        domainId: null,
        domainName: "Computadores",
      },
    ]);
  });
});

describe("resolveMlPricingCategory", () => {
  beforeEach(() => {
    meliFetch.mockReset();
  });

  it("prioriza o item confirmado e atualiza o nome oficial da categoria", async () => {
    meliFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { id: "MLB-CONFIRMED", category_id: "MLB1055" },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { id: "MLB1055", name: "Celulares e Smartphones" },
      });

    const result = await resolveMlPricingCategory({
      productName: "Smartphone",
      gtin: "7891234567890",
      confirmedCandidate: {
        mlItemId: "MLB-CONFIRMED",
        mlProductId: "MLB-PRODUCT",
      },
    });

    expect(result).toEqual({
      categoryId: "MLB1055",
      categoryName: "Celulares e Smartphones",
      categoryPath: [],
      categoryStatus: "confirmed_listing",
      categorySuggestions: [],
      categoryConfirmedAt: expect.any(Date),
    });
    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(meliFetch).toHaveBeenNthCalledWith(
      1,
      "/items/MLB-CONFIRMED",
      {}
    );
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/categories/MLB1055", {});
  });

  it("usa o produto confirmado quando nao existe item confirmado", async () => {
    meliFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          id: "MLB-PRODUCT",
          category_id: "MLB1648",
          category_name: "Informatica",
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          id: "MLB1648",
          name: "Informatica",
          path_from_root: [{ id: "MLB1000", name: "Eletronicos" }, { id: "MLB1648", name: "Informatica" }],
        },
      });

    const result = await resolveMlPricingCategory({
      productName: "Notebook",
      gtin: null,
      confirmedCandidate: {
        mlItemId: null,
        mlProductId: "MLB-PRODUCT",
      },
    });

    expect(result).toMatchObject({
      categoryId: "MLB1648",
      categoryName: "Informatica",
      categoryPath: [{ id: "MLB1000", name: "Eletronicos" }, { id: "MLB1648", name: "Informatica" }],
      categoryStatus: "confirmed_listing",
      categorySuggestions: [],
    });
    expect(result.categoryConfirmedAt).toBeInstanceOf(Date);
    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(meliFetch).toHaveBeenNthCalledWith(1, "/products/MLB-PRODUCT", {});
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/categories/MLB1648", {});
  });

  it("usa a busca exata por GTIN antes do preditor", async () => {
    meliFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          results: [{
            id: "MLB-CATALOG",
            category_id: "MLB1676",
            category_name: "Audio",
          }],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { id: "MLB1676", name: "Audio", path_from_root: [{ id: "MLB1676", name: "Audio" }] },
      });

    const result = await resolveMlPricingCategory({
      productName: "Fone de ouvido",
      gtin: "7891234567890",
      confirmedCandidate: null,
    });

    expect(result).toMatchObject({
      categoryId: "MLB1676",
      categoryName: "Audio",
      categoryPath: [{ id: "MLB1676", name: "Audio" }],
      categoryStatus: "confirmed_catalog",
      categorySuggestions: [],
    });
    expect(result.categoryConfirmedAt).toBeInstanceOf(Date);
    expect(meliFetch).toHaveBeenCalledTimes(2);
    expect(meliFetch).toHaveBeenNthCalledWith(1, "/products/search", {
      query: {
        status: "active",
        site_id: "MLB",
        product_identifier: "7891234567890",
      },
    });
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/categories/MLB1676", {});
  });

  it("usa o preditor com limite tres e devolve sugestoes sem confirmar", async () => {
    meliFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: [
        {
          category_id: "MLB1000",
          category_name: "Primeira",
          domain_id: "MLB-DOMAIN_A",
          domain_name: "Dominio A",
        },
        {
          category_id: "MLB2000",
          category_name: "Segunda",
          domain_id: "MLB-DOMAIN_B",
          domain_name: "Dominio B",
        },
        {
          category_id: "MLB3000",
          category_name: "Terceira",
          domain_id: null,
          domain_name: null,
        },
      ],
    });

    const result = await resolveMlPricingCategory({
      productName: "Produto sem GTIN",
      gtin: null,
      confirmedCandidate: null,
    });

    expect(result).toEqual({
      categoryId: "MLB1000",
      categoryName: "Primeira",
      categoryPath: [],
      categoryStatus: "suggested",
      categorySuggestions: [
        {
          categoryId: "MLB1000",
          categoryName: "Primeira",
          categoryPath: [],
          domainId: "MLB-DOMAIN_A",
          domainName: "Dominio A",
        },
        {
          categoryId: "MLB2000",
          categoryName: "Segunda",
          categoryPath: [],
          domainId: "MLB-DOMAIN_B",
          domainName: "Dominio B",
        },
        {
          categoryId: "MLB3000",
          categoryName: "Terceira",
          categoryPath: [],
          domainId: null,
          domainName: null,
        },
      ],
      categoryConfirmedAt: null,
    });
    expect(meliFetch).toHaveBeenCalledWith(
      "/sites/MLB/domain_discovery/search",
      { query: { q: "Produto sem GTIN", limit: 3 } }
    );
  });

  it("continua para GTIN e preditor quando nao consegue atualizar candidato confirmado", async () => {
    meliFetch
      .mockResolvedValueOnce({ ok: false, status: 404, body: {} })
      .mockRejectedValueOnce(new Error("falha temporaria GTIN"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: [{
          category_id: "MLB4000",
          category_name: "Categoria prevista",
          domain_id: "MLB-DOMAIN_C",
          domain_name: "Dominio C",
        }],
      });

    const result = await resolveMlPricingCategory({
      productName: "Produto legado",
      gtin: "7890000000000",
      confirmedCandidate: {
        mlItemId: "MLB-REMOVED",
        mlProductId: null,
      },
    });

    expect(result).toMatchObject({
      categoryId: "MLB4000",
      categoryName: "Categoria prevista",
      categoryStatus: "suggested",
      categoryConfirmedAt: null,
    });
    expect(meliFetch).toHaveBeenNthCalledWith(1, "/items/MLB-REMOVED", {});
    expect(meliFetch).toHaveBeenNthCalledWith(2, "/products/search", {
      query: {
        status: "active",
        site_id: "MLB",
        product_identifier: "7890000000000",
      },
    });
    expect(meliFetch).toHaveBeenNthCalledWith(
      3,
      "/sites/MLB/domain_discovery/search",
      { query: { q: "Produto legado", limit: 3 } }
    );
  });

  it("retorna missing quando nenhuma resposta oficial e valida", async () => {
    meliFetch.mockResolvedValue({
      ok: false,
      status: 503,
      body: {},
    });

    await expect(resolveMlPricingCategory({
      productName: "Produto desconhecido",
      gtin: "7890000000001",
      confirmedCandidate: null,
    })).resolves.toEqual({
      categoryId: null,
      categoryName: null,
      categoryPath: [],
      categoryStatus: "missing",
      categorySuggestions: [],
      categoryConfirmedAt: null,
    });
  });
});
