// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductSheetEditor, type SheetRow } from "@/components/ProductSheetEditor";

const base = {
  id: "child", title: "Produto", status: "pending", sku: "CHILD", gtin: "",
  brand: "", ncm: "", price: "", stock: "", cost: "", pesoLiquido: "",
  pesoBruto: "", largura: "", altura: "", profundidade: "",
  relationType: "simple", parentSku: ""
};

describe("relações na tabela de produtos", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetchMock);
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function render(products = [base]) {
    await act(async () => root.render(createElement(ProductSheetEditor, { products: products as SheetRow[] })));
  }

  function typeCell(index = 0) {
    const cell = container.querySelectorAll("select")[index];
    expect(cell, "a tabela precisa permitir selecionar o tipo").toBeTruthy();
    return cell as HTMLSelectElement;
  }

  function parentCell(index = 0) {
    const cell = container.querySelectorAll('input[aria-label="SKU pai"]')[index];
    expect(cell, "a variação precisa permitir editar o pai").toBeTruthy();
    return cell as HTMLInputElement;
  }

  async function selectType(value: string, index = 0) {
    await act(async () => {
      const cell = typeCell(index);
      cell.value = value;
      cell.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  async function setParent(value: string) {
    await act(async () => {
      const cell = parentCell();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(cell, value);
      cell.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => parentCell().dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  }

  async function paste(text: string, cell: HTMLElement) {
    await act(async () => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
      cell.dispatchEvent(event);
    });
  }

  function payload(index = 0) {
    return JSON.parse(fetchMock.mock.calls[index][1].body);
  }

  const manyRows = (count: number) => Array.from({ length: count }, (_, index) => ({
    ...base, id: `row-${index}`, title: `Produto ${index}`, sku: `SKU-${index}`
  }));
  async function nextPage() {
    await act(async () => (container.querySelector('button[aria-label="Próxima página"]') as HTMLButtonElement).click());
  }

  it("monta no máximo 50 linhas e preserva o rascunho ao trocar de página", async () => {
    await render(manyRows(60));
    expect(container.querySelectorAll("tbody tr")).toHaveLength(50);
    const sku = container.querySelector('input[aria-label="SKU"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(sku, "RASCUNHO");
      sku.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await nextPage();
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    expect((container.querySelector('input[aria-label="SKU"]') as HTMLInputElement).value).toBe("SKU-50");
    await act(async () => (container.querySelector('button[aria-label="Página anterior"]') as HTMLButtonElement).click());
    expect((container.querySelector('input[aria-label="SKU"]') as HTMLInputElement).value).toBe("RASCUNHO");
  });

  it("cola além do fim da página sem truncar os produtos seguintes", async () => {
    await render(manyRows(60));
    const sku = container.querySelectorAll('input[aria-label="SKU"]')[49] as HTMLInputElement;
    await paste("NOVO-49\nNOVO-50", sku);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/products/row-49/sheet-data", "/api/products/row-50/sheet-data"
    ]);
    await nextPage();
    expect((container.querySelector('input[aria-label="SKU"]') as HTMLInputElement).value).toBe("NOVO-50");
  });

  it("usa o índice absoluto ao colar na segunda página", async () => {
    await render(manyRows(60));
    await nextPage();
    await paste("NOVO-50\nNOVO-51", container.querySelector('input[aria-label="SKU"]') as HTMLInputElement);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/products/row-50/sheet-data", "/api/products/row-51/sheet-data"
    ]);
  });

  it("converte simples em principal sem abrir o produto", async () => {
    await render();
    await selectType("parent");
    expect(payload()).toEqual({ relationType: "parent", parentSku: "" });
    expect(container.textContent).toContain("✓ salvo");
  });

  it("aguarda SKU pai e salva a conversão em variação junto com a associação", async () => {
    await render();
    await selectType("variation");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Informe o SKU pai");
    await setParent("PAI-1");
    expect(payload()).toEqual({ relationType: "variation", parentSku: "PAI-1" });
    expect(container.textContent).toContain("✓ salvo");
  });

  it("reassocia uma variação enviando também seu tipo", async () => {
    await render([{ ...base, relationType: "variation", parentSku: "PAI-1" }]);
    await setParent("PAI-2");
    expect(payload()).toEqual({ relationType: "variation", parentSku: "PAI-2" });
  });

  it("limpa o pai ao converter e não reutiliza a associação anterior", async () => {
    await render([{ ...base, relationType: "variation", parentSku: "PAI-1" }]);
    await selectType("simple");
    expect(payload()).toEqual({ relationType: "simple", parentSku: "" });
    await selectType("variation");
    expect(parentCell().value).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cola tipo e SKU pai juntos, normaliza nomes e salva pais antes dos filhos", async () => {
    await render([base, { ...base, id: "parent", sku: "PAI-1" }]);
    await paste("Variação\tPAI-1\nProduto Principal\t\n", typeCell());
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/products/parent/sheet-data", "/api/products/child/sheet-data"
    ]);
    expect(payload(0)).toEqual({ relationType: "parent", parentSku: "" });
    expect(payload(1)).toEqual({ relationType: "variation", parentSku: "PAI-1" });
    expect(typeCell().value).toBe("variation");
  });

  it("aceita colar um único nome de tipo", async () => {
    await render();
    await paste("Produto pai", typeCell());
    expect(payload()).toEqual({ relationType: "parent", parentSku: "" });
    expect(typeCell().value).toBe("parent");
  });

  it("exibe a rejeição da API e permite corrigir o pai", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, error: "Pai não encontrado neste projeto." }) });
    await render([{ ...base, relationType: "variation", parentSku: "PAI-1" }]);
    await setParent("OUTRO");
    expect(container.textContent).toContain("Pai não encontrado neste projeto.");
    await setParent("PAI-2");
    expect(payload(1)).toEqual({ relationType: "variation", parentSku: "PAI-2" });
    expect(container.textContent).toContain("✓ salvo");
  });

  it("preserva os demais campos colados enquanto aguarda o SKU pai", async () => {
    await render();
    await paste("Variação\t\tNOVO", typeCell());
    expect(fetchMock).not.toHaveBeenCalled();
    await setParent("PAI-1");
    expect(payload()).toEqual({ sku: "NOVO", relationType: "variation", parentSku: "PAI-1" });
    expect((container.querySelector('input[aria-label="SKU"]') as HTMLInputElement).value).toBe("NOVO");
  });

  it("reenvia todos os campos do bloco quando o pai rejeitado é corrigido", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, error: "Pai inválido." }) });
    await render();
    await paste("Variação\tOUTRO\tNOVO", typeCell());
    await setParent("PAI-1");
    expect(payload(1)).toEqual({ sku: "NOVO", relationType: "variation", parentSku: "PAI-1" });
  });

  it("rejeita um tipo colado desconhecido sem gravar como simples", async () => {
    await render();
    await paste("Qualquer tipo", typeCell());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Tipo inválido");
    await selectType("parent");
    expect(payload()).toEqual({ relationType: "parent", parentSku: "" });
  });

  it("mantém a ordem das colagens nas colunas existentes", async () => {
    await render();
    expect(Array.from(container.querySelectorAll("th")).slice(0, 5).map((th) => th.textContent)).toEqual([
      "Tipo de produto", "Título do produto", "SKU pai", "SKU", "GTIN"
    ]);
    const sku = container.querySelector('input[aria-label="SKU"]') as HTMLInputElement;
    await paste("NOVO\t789\tMarca\t1234\t99,90\t10\t50,00\t1\t2\t3\t4\t5", sku);
    expect(payload()).toEqual({
      sku: "NOVO", gtin: "789", brand: "Marca", ncm: "1234", price: "99,90",
      stock: "10", cost: "50,00", pesoLiquido: "1", pesoBruto: "2",
      largura: "3", altura: "4", profundidade: "5"
    });
    expect(typeCell().value).toBe("simple");
  });

  it("atualiza o SKU pai exibido nas variações quando o principal é renomeado", async () => {
    await render([
      { ...base, relationType: "variation", parentSku: "PAI-1" },
      { ...base, id: "parent", sku: "PAI-1", relationType: "parent" }
    ]);
    const sku = container.querySelectorAll('input[aria-label="SKU"]')[1] as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(sku, "PAI-2");
      sku.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => sku.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(parentCell().value).toBe("PAI-2");
    await paste("Variação", typeCell());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("desvincula filhos antes de converter o principal em uma variação", async () => {
    await render([
      { ...base, id: "parent", sku: "PAI-1", relationType: "parent" },
      { ...base, relationType: "variation", parentSku: "PAI-1" }
    ]);
    await paste("Variação\tPAI-2\nProduto Simples\t", typeCell());
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/products/child/sheet-data", "/api/products/parent/sheet-data"
    ]);
    expect(payload(0)).toEqual({ relationType: "simple", parentSku: "" });
    expect(payload(1)).toEqual({ relationType: "variation", parentSku: "PAI-2" });
  });

  it("mantém a cascata do SKU durante a colagem de pai e variação juntos", async () => {
    await render([
      { ...base, id: "parent", sku: "PAI-1", relationType: "parent" },
      { ...base, relationType: "variation", parentSku: "PAI-1" }
    ]);
    const line = (code: string, type: string, parent: string) =>
      [type, parent, code, "", "", "", "", "", "", "", "", "", "", ""].join("\t");
    await paste(`${line("PAI-2", "Produto Principal", "")}\n${line("CHILD", "Variação", "PAI-1")}`, typeCell());
    expect(payload(1).parentSku).toBe("PAI-2");
    expect(parentCell(1).value).toBe("PAI-2");
  });

  it("atualiza o bloco quando a colagem reenvia uma renomeação de SKU pendente", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, error: "Falha temporária." }) });
    await render([
      { ...base, id: "parent", sku: "PAI-1", relationType: "parent" },
      { ...base, relationType: "variation", parentSku: "PAI-1" }
    ]);
    const sku = container.querySelector('input[aria-label="SKU"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(sku, "PAI-2");
      sku.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => sku.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    await paste("Produto Principal\t\nVariação\tPAI-1", typeCell());
    expect(payload(1).sku).toBe("PAI-2");
    expect(payload(2).parentSku).toBe("PAI-2");
    expect(parentCell(1).value).toBe("PAI-2");
  });
});
