// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProductCatalogSpreadsheet } from "@/components/ProductCatalogSpreadsheet";

it("seleciona um bloco, copia TSV e cola várias colunas sem salvar automaticamente", async () => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn());
  const container = document.createElement("div"); document.body.appendChild(container);
  const root = createRoot(container);
  const base = { title: "Produto", status: "ai_approved", relationType: "simple", parentSku: "", gtin: "", brand: "", ncm: "", price: "10", stock: "1", cost: "", pesoLiquido: "", pesoBruto: "", largura: "", altura: "", profundidade: "" };
  await act(async () => root.render(createElement(ProductCatalogSpreadsheet, { products: [{ ...base, id: "a", sku: "A" }, { ...base, id: "b", sku: "B" }] })));
  const cell = (row: number, col: number) => container.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)!;
  try {
    expect(container.textContent).not.toContain("Todas as colunas");
    await act(async () => cell(0, 0).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true })));
    expect(container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(2);
    await act(async () => cell(0, 0).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true })));
    expect(container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(4);
    const copied = vi.fn();
    await act(async () => { const event = new Event("copy", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { setData: copied } }); cell(0, 0).dispatchEvent(event); });
    expect(copied).toHaveBeenCalledWith("text/plain", "Produto Simples\tProduto\nProduto Simples\tProduto");
    await act(async () => { const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => "Produto Simples\tNome A\nProduto Simples\tNome B" } }); cell(0, 0).dispatchEvent(event); });
    expect(container.textContent).toContain("2 produtos alterados");
    expect(fetch).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); }
});

it("salva a reassociação das filhas antes de converter o principal", async () => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }); vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container);
  const base = { title: "Pai", status: "ai_approved", parentSku: "", gtin: "", brand: "", ncm: "", price: "10", stock: "1", cost: "", pesoLiquido: "", pesoBruto: "", largura: "", altura: "", profundidade: "" };
  await act(async () => root.render(createElement(ProductCatalogSpreadsheet, { products: [
    { ...base, id: "p", sku: "P", relationType: "parent" },
    { ...base, id: "c", sku: "C", title: "Filho", parentSku: "P", relationType: "variation" },
    { ...base, id: "q", sku: "Q", relationType: "parent" }
  ] })));
  try {
    const cell = container.querySelector('[data-cell="0:0"]')!;
    await act(async () => { const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => "Produto Simples\tPai\t\tP\t\nVariação\tFilho\t\tC\tQ" } }); cell.dispatchEvent(event); });
    await act(async () => [...container.querySelectorAll("button")].find(b => b.textContent === "Salvar alterações")!.click());
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual(["/api/products/c/sheet-data", "/api/products/p/sheet-data"]);
    expect(container.textContent).toContain("Todas as alterações salvas");
    // Uma troca encadeada com espaços nos SKUs precisa ser recusada antes de cascatas de vinculo.
    await act(async () => { const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => "Produto Simples\tPai\t\t Q \t\nVariação\tFilho\t\tC\tQ\nProduto Principal\tPai\t\tR\t" } }); cell.dispatchEvent(event); });
    await act(async () => [...container.querySelectorAll("button")].find(b => b.textContent === "Salvar alterações")!.click());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("já pertence a outro produto");

  } finally { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); }
});

it("recusa linhas excedentes sem bloquear a próxima edição válida", async () => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div"); document.body.appendChild(container); const root = createRoot(container);
  const base = { id: "a", sku: "A", title: "Produto", status: "ai_approved", relationType: "simple", parentSku: "", gtin: "", brand: "", ncm: "", price: "10", stock: "1", cost: "", pesoLiquido: "", pesoBruto: "", largura: "", altura: "", profundidade: "" };
  await act(async () => root.render(createElement(ProductCatalogSpreadsheet, { products: [base] })));
  try {
    const cell = container.querySelector('[data-cell="0:0"]')!;
    const paste = async (text: string) => act(async () => { const event = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { getData: () => text } }); cell.dispatchEvent(event); });
    await paste("Produto Simples\nProduto Principal");
    expect(container.textContent).toContain("ultrapassa as linhas");
    await paste("Produto Principal");
    expect(container.textContent).toContain("1 produtos alterados");
    expect(container.querySelectorAll('[data-product-id]')).toHaveLength(1);
  } finally { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); }
});
