// @vitest-environment happy-dom
import React, { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpreadsheetGrid } from "@/components/SpreadsheetGrid";
import { type SheetRow } from "@/lib/spreadsheet-grid";
import { REQUIRED_SPREADSHEET_COLUMNS, SHEET_PARENT_SKU_COLUMN } from "@/lib/spreadsheet";

let container: HTMLDivElement, root: Root;
const columns = [REQUIRED_SPREADSHEET_COLUMNS[0], REQUIRED_SPREADSHEET_COLUMNS[1], SHEET_PARENT_SKU_COLUMN, ...REQUIRED_SPREADSHEET_COLUMNS.slice(2)];
const initial = () => [
  { "Tipo de Produto": "Produto Principal", "Código SKU": "0001", "SKU do pai": "", "Nome do Produto": "Peça azul" },
  { "Tipo de Produto": "Variação", "Código SKU": "0002", "SKU do pai": "0001", "Nome do Produto": "Peça verde" }
];
beforeEach(() => {
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function mount(rows = initial()) {
  function Harness() { const [value, setValue] = useState<SheetRow[]>(rows); return createElement(SpreadsheetGrid, { rows: value, onChange: setValue, showParentSku: true }); }
  await act(async () => root.render(createElement(Harness)));
}
const field = (row: number, col: number) => container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[aria-label="Linha ${row + 1}, ${columns[col]}"]`)!;
const cell = (row: number, col: number) => field(row, col).closest<HTMLElement>('[role="gridcell"]')!;
async function point(row: number, col: number, shiftKey = false) {
  await act(async () => { cell(row, col).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1, shiftKey })); document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
}
async function key(key: string, options: KeyboardEventInit = {}) {
  let event!: KeyboardEvent;
  await act(async () => { event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }); document.activeElement!.dispatchEvent(event); });
  return event;
}
async function clipboard(type: "copy" | "paste", text = "") {
  const data = { getData: () => text, setData: vi.fn() };
  let event!: Event;
  await act(async () => { event = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: data }); document.activeElement!.dispatchEvent(event); });
  return { data, event };
}
async function input(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => { Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
}

it("seleciona arrastando em direção inversa e copia o retângulo com SKU do pai", async () => {
  await mount();
  await act(async () => cell(1, 2).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1 })));
  await act(async () => cell(0, 1).dispatchEvent(new PointerEvent("pointerover", { bubbles: true, buttons: 1 })));
  await act(async () => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })));
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(4);
  expect((await clipboard("copy")).data.setData).toHaveBeenCalledWith("text/plain", "0001\t\n0002\t0001");
});
it("estende com Shift, preenche um intervalo e desfaz/refaz em uma operação", async () => {
  await mount(); await point(0, 1); await point(1, 2, true);
  await clipboard("paste", "0009");
  expect(field(0, 1).value).toBe("0009"); expect(field(1, 2).value).toBe("0009");
  await key("z", { ctrlKey: true });
  expect(field(0, 1).value).toBe("0001"); expect(field(1, 2).value).toBe("0001");
  await key("z", { metaKey: true, shiftKey: true }); expect(field(1, 2).value).toBe("0009");
});
it("limpa um intervalo, desfaz e invalida refazer após uma nova alteração", async () => {
  await mount(); await point(0, 1); await point(1, 2, true); await key("Delete");
  expect(field(0, 1).value).toBe(""); expect(field(1, 2).value).toBe("");
  await key("z", { metaKey: true }); expect(field(0, 1).value).toBe("0001");
  await clipboard("paste", "outro"); await key("z", { ctrlKey: true, shiftKey: true });
  expect(field(0, 1).value).toBe("outro");
});
it("cola blocos a partir de Tipo, cria linhas e mantém o destaque", async () => {
  await mount(); await point(1, 0); await clipboard("paste", "Produto Simples\t0003\nVariação\t0004");
  expect(field(1, 0).value).toBe("Produto Simples"); expect(field(2, 1).value).toBe("0004");
  expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(4);
  await key("z", { ctrlKey: true }); expect(container.querySelector('[aria-label="Linha 3, Código SKU"]')).toBeNull();
});
it("recusa blocos além da última coluna sem alterar células", async () => {
  await mount(); await point(0, columns.length - 1); await clipboard("paste", "a\tb");
  expect(container.textContent).toContain("ultrapassa a última coluna"); expect(field(0, columns.length - 1).value).toBe("");
});
it("navega com setas, Tab e Enter e estende com Shift+setas", async () => {
  await mount(); await point(0, 1); await key("ArrowRight"); expect(document.activeElement).toBe(cell(0, 2));
  await key("Tab"); expect(document.activeElement).toBe(cell(0, 3));
  await key("Enter"); expect(document.activeElement).toBe(cell(1, 3));
  await key("ArrowLeft", { shiftKey: true }); expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(2);
  await key("Tab", { shiftKey: true }); expect(document.activeElement).toBe(cell(1, 2));
});
it("digitação inicia edição; Escape cancela e Enter confirma como uma alteração", async () => {
  await mount(); await point(0, 1); await key("A");
  expect(document.activeElement).toBe(field(0, 1)); expect(field(0, 1).value).toBe("A");
  await input(field(0, 1) as HTMLInputElement, "ABC"); await key("Escape"); expect(field(0, 1).value).toBe("0001");
  await key("F2"); await input(field(0, 1) as HTMLInputElement, "0008");
  expect((await clipboard("copy")).event.defaultPrevented).toBe(false);
  expect((await clipboard("paste", "valor")).event.defaultPrevented).toBe(false);
  expect((await key("z", { ctrlKey: true })).defaultPrevented).toBe(false);
  await key("Enter"); expect(field(0, 1).value).toBe("0008"); expect(document.activeElement).toBe(cell(1, 1));
  await key("z", { ctrlKey: true }); expect(field(0, 1).value).toBe("0001");
});
it("permite editar Tipo e cancelar com Escape", async () => {
  await mount(); await point(0, 0); await key("F2");
  await act(async () => { const select = field(0, 0); select.value = "Variação"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await key("Escape"); expect(field(0, 0).value).toBe("Produto Principal");
});
it("duplo clique permite editar campos com quebras de linha", async () => {
  await mount(); const col = columns.indexOf("Principais informações do produto"); await point(0, col);
  await act(async () => cell(0, col).dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
  expect(field(0, col).tagName).toBe("TEXTAREA");
  await input(field(0, col) as HTMLTextAreaElement, "Linha 1\nLinha 2"); await key("Tab");
  await point(0, col); expect((await clipboard("copy")).data.setData).toHaveBeenCalledWith("text/plain", '"Linha 1\nLinha 2"');
});
it("inclui preenchimento para baixo no histórico", async () => {
  await mount(); const fill = field(0, 1).parentElement!.querySelector<HTMLButtonElement>('button[aria-label="Preencher para baixo"]')!;
  await act(async () => fill.click()); expect(field(1, 1).value).toBe("0001");
  await point(0, 1); await key("z", { ctrlKey: true }); expect(field(1, 1).value).toBe("0002");
});

it("permite desfazer a limpeza completa pelos botões mesmo com a grade vazia", async () => {
  await mount();
  const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent?.trim() === text)!;
  await act(async () => button("Limpar").click()); expect(container.querySelector('[role="grid"]')).toBeNull();
  await act(async () => button("Desfazer").click()); expect(field(1, 1).value).toBe("0002");
  await act(async () => button("Refazer").click()); expect(container.querySelector('[role="grid"]')).toBeNull();
});

it("novo conteúdo externo descarta o histórico anterior", async () => {
  function Harness() {
    const [rows, setRows] = useState<SheetRow[]>(initial());
    return createElement(React.Fragment, {}, createElement("button", { onClick: () => setRows([{ "Código SKU": "EXTERNO" }]) }, "Substituir"), createElement(SpreadsheetGrid, { rows, onChange: setRows, showParentSku: true }));
  }
  await act(async () => root.render(createElement(Harness)));
  await point(0, 1); await clipboard("paste", "editado");
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  await point(0, 1); await key("z", { ctrlKey: true }); expect(field(0, 1).value).toBe("EXTERNO");
});

it("Tab permite sair da primeira e última células", async () => {
  await mount(); await point(0, 0); expect((await key("Tab", { shiftKey: true })).defaultPrevented).toBe(false);
  await point(1, columns.length - 1); expect((await key("Tab")).defaultPrevented).toBe(false);
});
