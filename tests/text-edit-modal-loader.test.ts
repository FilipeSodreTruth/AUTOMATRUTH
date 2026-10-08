// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TextEditModalLoader } from "@/components/products/TextEditModalLoader";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

describe("abertura do editor sob demanda", () => {
  let container: HTMLDivElement;
  let root: Root;
  let resolve: (response: Response) => void;
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
  async function render() {
    await act(async () => root.render(createElement(TextEditModalLoader, {
      productId: "p1", productName: "Radiador", onClose() {}, onStatusChange() {}
    })));
  }
  it("aguarda os dados antes de permitir editar e apresenta a descrição salva", async () => {
    await render();
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Carregando");
    expect(container.querySelector("textarea")).toBeNull();
    await act(async () => resolve(Response.json({ ok: true, product: { id: "p1", originalName: "Radiador", decisions: [],
      aiGenerations: [{ titleSeo: "Título salvo", descriptionHtml: "<p>Descrição salva</p>" }]
    } })));
    const fields = container.querySelectorAll("textarea");
    expect(fields[0].value).toBe("Título salvo");
    expect(fields[1].value).toBe("Descrição salva");
  });
  it("exibe uma falha de acesso sem abrir um editor vazio", async () => {
    await render();
    await act(async () => resolve(Response.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 })));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Produto nao encontrado.");
    expect(container.querySelector("textarea")).toBeNull();
  });
  it("cancela a busca quando o modal fecha", async () => {
    await render();
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true);
  });
});
