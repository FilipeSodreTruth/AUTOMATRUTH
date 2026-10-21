// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { productsToCsv } from "@/lib/sheet-csv";
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { SheetToolbar } from "@/components/products/SheetToolbar";

const csv = productsToCsv([{
  rowId: "filha-1", blingProductId: null, sku: "NOVA-VAR", parentSku: "NOVO-PAI", relationType: "variation",
  originalName: "Produto", ncm: null, price: 10, stock: 1, cost: 5, gtin: null, brand: null, productType: null, rawSpreadsheetData: null
}]);
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const fetchMock = vi.fn();
beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset(); refresh.mockReset();
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(SheetToolbar)));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function upload() {
  const input = container.querySelector('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [{ name: "produtos.csv", text: async () => csv }] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

describe("atualizacao por planilha na barra de produtos", () => {
  it("envia identidade, SKU e pai editados e informa os vinculos atualizados", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, updated: 1, created: 0, failed: 0, linkedVariationsUpdated: 1 })));
    await upload();
    const rows = JSON.parse(fetchMock.mock.calls[0][1].body).rows;
    expect(rows[0]).toMatchObject({ ID: "filha-1", "Código SKU": "NOVA-VAR", "SKU do pai": "NOVO-PAI" });
    expect(container.textContent).toContain("1 vínculo(s) atualizado(s)");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("exibe erro de linha sem atualizar a tela quando o vinculo e recusado", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false, error: "Linha 2: SKU pai inexistente." }), { status: 400 }));
    await upload();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Linha 2: SKU pai inexistente.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("exibe o motivo de uma criacao recusada mesmo quando outras linhas foram atualizadas", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, updated: 1, created: 0, failed: 1, results: [{ ok: false, rowIndex: 3, error: "SKU sem cadastro permitido." }] })));
    await upload();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Linha 3: SKU sem cadastro permitido.");
    expect(refresh).toHaveBeenCalledOnce();
  });
});
