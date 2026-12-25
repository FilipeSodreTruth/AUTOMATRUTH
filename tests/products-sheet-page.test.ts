import React, { Children, isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany } } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({ id: "u", role: "operador" }), isAdmin: () => false, isCliente: () => false }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: async () => ({ id: "project" }) }));
import ProductsPage from "@/app/products/(lista)/page";
import { ProductCatalogSpreadsheet } from "@/components/ProductCatalogSpreadsheet";

function sheetProps(node: ReactNode): { products: Array<Record<string, unknown>> } | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode; products: Array<Record<string, unknown>> }>(child)) continue;
    if (child.type === ProductCatalogSpreadsheet) return child.props;
    const nested = sheetProps(child.props.children);
    if (nested) return nested;
  }
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  findMany.mockReset();
});

describe("consulta da planilha", () => {
  it("seleciona só dados usados, sem trazer descrições e payloads completos da IA", async () => {
    findMany.mockResolvedValue([]);
    await ProductsPage({ searchParams: Promise.resolve({ view: "sheet" }) });
    expect(findMany).toHaveBeenCalledWith({
      where: { projectId: "project" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, originalName: true, status: true, sku: true, gtin: true,
        brand: true, ncm: true, price: true, stock: true, cost: true,
        rawSpreadsheetData: true, relationType: true, productType: true, parentSku: true,
        aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true } }
      }
    });
  });

  it("preserva título, medidas, tipo e pai na projeção enxuta", async () => {
    findMany.mockResolvedValue([{
      id: "p", originalName: "Original", status: "pending", sku: "SKU", relationType: "variation", parentSku: "PAI",
      price: 99.9, cost: 40, aiGenerations: [{ titleSeo: "Título SEO" }],
      rawSpreadsheetData: JSON.stringify({ PesoLiquido: "1", Altura: "10", BlingVariationAttributes: "Cor:Azul;Tamanho:P" })
    }]);
    const page = await ProductsPage({ searchParams: Promise.resolve({ view: "sheet" }) });
    expect(sheetProps(page)?.products).toEqual([expect.objectContaining({
      id: "p", title: "Título SEO", originalName: "Original", blingAttributes: "Cor:Azul;Tamanho:P", relationType: "variation", parentSku: "PAI",
      pesoLiquido: "1", altura: "10", price: "99,9", cost: "40"
    })]);
  });
});
