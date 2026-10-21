// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompetitivenessPanel } from "@/components/opportunities/CompetitivenessPanel";
import { selectionFixture } from "./fixtures/opportunities/scan-selection";
import { recalculateScanSelection } from "@/lib/opportunities/scan-selection";
import { resumirProdutos } from "@/lib/opportunities/competitiveness-view";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const fetchMock = vi.fn();
const fixture = selectionFixture();
const updated = (ids: string[]) => {
  const produto = recalculateScanSelection(fixture.item, fixture.previous, ids);
  return { ok: true, produto, resumo: resumirProdutos([produto]), revisao: "test-revision" };
};
const response = (ids: string[]) => new Response(JSON.stringify(updated(ids)));
const check = (id: string) => container.querySelector<HTMLInputElement>(`input[aria-label="Comparar Torneira ${id}"]`)!;
const buttons = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(b => b.textContent?.includes(text));

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url, options) => options?.method === "PATCH"
    ? response(JSON.parse(options.body).selectedIds)
    : new Response(JSON.stringify({ ok: true, produto: { nome: "Torneira", custo: 10 }, mercado: null, cenarios: [] })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
async function expand() {
  await act(async () => root.render(createElement(CompetitivenessPanel, { studyId: "b1", guardado: fixture.snapshot })));
  await act(async () => buttons("· ver")[0].click());
}

describe("seleção de anúncios na tela de competitividade", () => {
  it("desmarcar salva automaticamente e mantém o anúncio disponível para re inclusão", async () => {
    await expand();
    expect(check("1")).toBeTruthy();
    expect(check("1").checked).toBe(true);
    await act(async () => check("1").click());
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === "PATCH")!;
    expect(patch[0]).toBe("/api/opportunities/scan/item/p1/comparables");
    expect(JSON.parse(patch[1].body)).toEqual({ selectedIds: ["c2", "c3"], expectedRevision: fixture.snapshot.calculadoEm });
    expect(check("1").checked).toBe(false);
    expect(container.textContent).toContain("Muito competitivo");
    await act(async () => check("1").click());
    expect(check("1").checked).toBe(true);
    const lastPatch = fetchMock.mock.calls.filter(([, options]) => options?.method === "PATCH").at(-1)!;
    expect(JSON.parse(lastPatch[1].body).expectedRevision).toBe("test-revision");
  });

  it("usar só este compara com o anúncio correto e atualiza o veredito", async () => {
    await expand();
    await act(async () => buttons("Usar só este")[0].click());
    expect(check("1").checked).toBe(true);
    expect(check("2").checked).toBe(false);
    expect(check("3").checked).toBe(false);
    expect(container.textContent).toContain("Não competitivo");
    expect(container.textContent).toMatch(/amostra pequena/i);
  });

  it("durante o salvamento bloqueia exportação e novos cálculos", async () => {
    await expand();
    let complete!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { complete = resolve; }));
    await act(async () => check("1").click());
    expect(check("1").disabled).toBe(true);
    expect(buttons("Recalcular")[0].disabled).toBe(true);
    const download = Array.from(container.querySelectorAll("a")).find(a => a.textContent?.includes("Baixar planilha"))!;
    expect(download.hasAttribute("href")).toBe(false);
    expect(container.textContent).toMatch(/salvando.*recalculando/i);
    await act(async () => complete(response(["c2", "c3"])));
    expect(check("1").disabled).toBe(false);
    expect(download.hasAttribute("href")).toBe(true);
  });

  it("erro de salvamento preserva a última seleção e permite tentar novamente", async () => {
    await expand();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Nao foi possivel salvar a selecao." }), { status: 503 }));
    await act(async () => check("1").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/salvar/i);
    expect(check("1").checked).toBe(true);
    expect(check("1").disabled).toBe(false);
    await act(async () => check("1").click());
    expect(check("1").checked).toBe(false);
  });

  it.each(["conflito", "conexao"])("bloqueia CSV apos falha de %s ate confirmar uma selecao salva", async (failure) => {
    await expand();
    if (failure === "conflito") {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Resultado alterado em outra aba." }), { status: 409 }));
    } else {
      fetchMock.mockRejectedValueOnce(new TypeError("Conexao interrompida apos enviar a selecao."));
    }
    await act(async () => check("1").click());
    const download = Array.from(container.querySelectorAll("a")).find(a => a.textContent?.includes("Baixar planilha"))!;
    expect(download.hasAttribute("href")).toBe(false);
    expect(download.getAttribute("aria-disabled")).toBe("true");
    expect(check("1").checked).toBe(true);
    await act(async () => check("1").click());
    expect(check("1").checked).toBe(false);
    expect(download.hasAttribute("href")).toBe(true);
  });

  it("recalculo concluido libera CSV depois de um conflito de selecao", async () => {
    await expand();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Resultado alterado em outra aba." }), { status: 409 }));
    await act(async () => check("1").click());
    const { produtos, ...fim } = fixture.snapshot;
    const stream = [
      { tipo: "inicio", total: produtos.length, parametros: fixture.snapshot.parametros },
      ...produtos.map(produto => ({ tipo: "produto", produto })),
      { tipo: "fim", ...fim, revisao: "recalculado" }
    ].map(event => JSON.stringify(event)).join("\n") + "\n";
    fetchMock.mockResolvedValueOnce(new Response(stream));
    await act(async () => buttons("Recalcular")[0].click());
    const download = Array.from(container.querySelectorAll("a")).find(a => a.textContent?.includes("Baixar planilha"))!;
    expect(download.hasAttribute("href")).toBe(true);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("desmarcar todos limpa o veredito e deixa os anúncios disponíveis", async () => {
    await expand();
    await act(async () => buttons("Desmarcar todos")[0].click());
    expect([check("1"), check("2"), check("3")].every(input => !input.checked)).toBe(true);
    expect(container.textContent).toContain("Nenhum anúncio selecionado");
    await act(async () => buttons("Usar só este")[1].click());
    expect(check("2").checked).toBe(true);
    expect(container.textContent).toContain("Muito competitivo");
  });

  it("exige recalcular parâmetros editados antes de revisar os anúncios", async () => {
    await expand();
    const margin = container.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(margin, "25");
      margin.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(check("1").disabled).toBe(true);
    expect(container.textContent).toMatch(/recalcule para aplicar os novos parâmetros/i);
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  });
});
