import { describe, expect, it } from "vitest";
import {
  isConfirmedMlPricingCategory,
  parseMlCategorySuggestions,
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
        domainId: "MLB-CELLPHONES",
        domainName: "Telefonia",
      },
      {
        categoryId: "MLB456",
        categoryName: "Acessorios",
        domainId: null,
        domainName: null,
      },
      {
        categoryId: "MLB789",
        categoryName: "Informatica",
        domainId: null,
        domainName: "Computadores",
      },
    ]);
  });
});
