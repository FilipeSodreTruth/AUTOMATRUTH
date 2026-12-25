// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductsWorklist } from "@/components/products/ProductsWorklist";
import type { QueueProduct } from "@/lib/product-queue";
import { clearAllSelectionsForTests } from "@/lib/selection-storage";
import { loadFilteredQueue } from "@/lib/filtered-queue";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ children, prefetch: _prefetch, ...props }: any) => createElement("a", props, children) }));

function products(count: number): QueueProduct[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, originalName: `Radiador ${i}`, sku: `SKU${i}`, gtin: null, parentSku: null,
    imageSet: "padrao", relationType: "simple", cloneParentData: false, shareParentDescription: false,
    status: i % 2 ? "ai_approved" : "pending_review", useOwnImages: false, ownImages: null,
    manualPhotoUrl: null, confidenceLevel: "alta", scoreChosen: 90,
    blingExportedAt: null, olistExportedAt: null, decisions: [], candidates: [], images: [], category: null, hasAi: true
  }));
}
function view(rows: QueueProduct[]) {
  return createElement(ProductsWorklist, {
    products: rows, isAdmin: true, isCliente: false, initialFilter: "todos", initialImgFilter: "all",
    initialCategoryFilter: "all", projectId: "render-test", requiredPhotoCount: 4, baseOnly: true,
    blingTag: "", projectErp: "bling", categories: []
  });
}

describe("carga inicial da lista de produtos", () => {
  let root: Root | undefined;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    clearAllSelectionsForTests();
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
    container.remove();
    vi.unstubAllGlobals();
  });

  it("mantém o HTML inicial leve mesmo com mil produtos e informa o carregamento", () => {
    const html = renderToString(view(products(1000)));
    expect(Buffer.byteLength(html)).toBeLessThan(20000);
    expect(html).toContain("Carregando lista");
    expect(html).not.toContain("Radiador 999");
  });

  it("hidrata sem erros e mantém todas as linhas, ordem, filtros e seleção em massa", async () => {
    const rows = products(40);
    container.innerHTML = renderToString(view(rows));
    const errors: unknown[] = [];
    await act(async () => { root = hydrateRoot(container, view(rows), { onRecoverableError: error => errors.push(error) }); });
    expect(errors).toEqual([]);
    expect(container.querySelector('[data-products-preview]')).toBeNull();
    expect(container.querySelectorAll("tbody tr")).toHaveLength(40);
    expect(loadFilteredQueue("render-test")).toEqual(rows.map(p => p.id));
    const all = container.querySelector<HTMLInputElement>('input[aria-label="Selecionar todos"]')!;
    await act(async () => all.click());
    expect(container.querySelectorAll('tbody input[type="checkbox"]:checked')).toHaveLength(40);
    const situation = [...container.querySelectorAll("select")].find(select => [...select.options].some(option => option.value === "revisar"))!;
    await act(async () => {
      situation.value = "revisar";
      situation.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(20);
    expect(loadFilteredQueue("render-test")).toEqual(rows.filter(p => p.status === "pending_review").map(p => p.id));
    await act(async () => all.click());
    expect(container.querySelectorAll('tbody input[type="checkbox"]:checked')).toHaveLength(0);
  });
});
