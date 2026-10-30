// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualDescriptionPanel } from "@/components/ManualDescriptionPanel";
import { ProductAiPanel } from "@/components/ProductAiPanel";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const description = "Descrição pronta & revisada pelo cliente.\nMedida < 10 cm. Não reescrever!";
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, chars: description.length }))));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

async function render() {
  await act(async () => root.render(createElement(ManualDescriptionPanel, { productId: "p1", initialDescription: description, initialLink: "https://example.com/produto" })));
}
function button(label: string) {
  const found = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(label));
  expect(found, `Botão ${label}`).toBeDefined();
  return found!;
}

describe("ações da descrição manual", () => {
  it("gera, revisa e aprova pelo fluxo normal, sem o antigo modo de teste local", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ok: true, titleSeo: "Título gerado", descriptionHtml: "<p>Descrição gerada</p>" })));
    await act(async () => root.render(createElement(ProductAiPanel, {
      productId: "p1", canGenerate: true, disabledReason: "", initialTitleSeo: "", initialDescriptionHtml: "", initialStatus: "manual_source",
      ...{ localJevPreviewEnabled: true }
    })));
    await act(async () => button("Gerar descrição").click());
    expect(fetch).toHaveBeenCalledWith("/api/products/p1/generate-ai", expect.objectContaining({ body: "{}" }));
    expect(container.querySelector<HTMLTextAreaElement>("#product-description-preview-text")?.value).toBe("Descrição gerada");
    expect(container.textContent).not.toMatch(/Jev|Salvar nova versão|Prévia local/);
    await act(async () => button("Aprovar texto").click());
    expect(fetch).toHaveBeenLastCalledWith("/api/products/p1/ai-approval", expect.objectContaining({ body: JSON.stringify({ status: "ai_approved", titleSeo: "Título gerado", descriptionHtml: "<p>Descrição gerada</p>" }) }));
  });

  it("usa descrição final diretamente, sem salvar como referência", async () => {
    await render();
    await act(async () => button("Usar esta descrição e gerar título").click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/products/p1/final-description", expect.objectContaining({ body: JSON.stringify({ description }) }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Descrição salva sem alterações");
  });

  it("salva a referência antes de gerar título e descrição", async () => {
    await render();
    await act(async () => button("Salvar e gerar descrição").click());
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/products/p1/manual-ml-description", expect.objectContaining({ body: JSON.stringify({ link: "https://example.com/produto", description }) }));
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/products/p1/generate-ai", expect.objectContaining({ body: "{}" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("não gera quando a gravação da referência falha", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ok: false, error: "Não foi possível salvar." }), { status: 500 }));
    await render();
    await act(async () => button("Salvar e gerar descrição").click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível salvar.");
    expect(button("Salvar e gerar descrição").disabled).toBe(false);
  });

  it("falha de geração informa que a referência já foi salva", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: "IA indisponível" }), { status: 500 }));
    await render();
    await act(async () => button("Salvar e gerar descrição").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("referência foi salva");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("IA indisponível");
  });

  it("falha de rede mantém o texto e libera nova tentativa", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("Sem conexão"));
    await render();
    await act(async () => button("Usar esta descrição e gerar título").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Sem conexão");
    expect(container.querySelector("textarea")?.value).toBe(description);
    expect(button("Usar esta descrição e gerar título").disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("bloqueia ambas as ações enquanto uma está pendente", async () => {
    let resolve!: (value: Response) => void;
    vi.mocked(fetch).mockImplementation(() => new Promise((r) => { resolve = r; }));
    await render();
    await act(async () => button("Usar esta descrição e gerar título").click());
    expect(Array.from(container.querySelectorAll("button")).every((b) => b.disabled)).toBe(true);
    await act(async () => resolve(new Response(JSON.stringify({ ok: true }))));
    expect(button("Usar esta descrição e gerar título").disabled).toBe(false);
  });

  it("editor recebe o resultado novo após atualizar a página sem desmontar", async () => {
    const props = { productId: "p1", canGenerate: true, disabledReason: "", initialTitleSeo: "Título antigo", initialDescriptionHtml: "<p>Texto antigo</p>", initialStatus: "ai_generated" };
    await act(async () => root.render(createElement(ProductAiPanel, props)));
    await act(async () => root.render(createElement(ProductAiPanel, { ...props, initialTitleSeo: "Título novo", initialDescriptionHtml: "<p> Descrição &amp; conteúdo &lt; 10 cm &gt; 2 cm<br><br><br>Final </p>" })));
    await act(async () => button("Ver/editar texto").click());
    expect(container.querySelector("textarea")?.value).toBe("Título novo");
    expect(container.querySelector<HTMLTextAreaElement>("#product-description-preview-text")?.value).toBe(" Descrição & conteúdo < 10 cm > 2 cm\n\n\nFinal ");
  });

  it("editor aberto sem alterações também recebe a descrição final", async () => {
    const props = { productId: "p1", canGenerate: true, disabledReason: "", initialTitleSeo: "Antigo", initialDescriptionHtml: "<p>Antigo</p>", initialStatus: "ai_generated" };
    await act(async () => root.render(createElement(ProductAiPanel, props)));
    await act(async () => button("Ver/editar texto").click());
    await act(async () => root.render(createElement(ProductAiPanel, { ...props, initialDescriptionHtml: "<p>Descrição nova</p>" })));
    expect(container.querySelector<HTMLTextAreaElement>("#product-description-preview-text")?.value).toBe("Descrição nova");
  });

  it("preserva rascunho aberto e impede aprovar por cima de uma descrição recém-salva", async () => {
    const props = { productId: "p1", canGenerate: true, disabledReason: "", initialTitleSeo: "Antigo", initialDescriptionHtml: "<p>Antigo</p>", initialStatus: "ai_generated" };
    await act(async () => root.render(createElement(ProductAiPanel, props)));
    await act(async () => button("Ver/editar texto").click());
    const field = container.querySelector<HTMLTextAreaElement>("#product-description-preview-text")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Rascunho do operador");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => root.render(createElement(ProductAiPanel, { ...props, initialDescriptionHtml: "<p>Descrição nova</p>" })));
    expect(field.value).toBe("Rascunho do operador");
    expect(button("Aprovar texto").disabled).toBe(true);
    expect(container.textContent).toContain("Uma nova versão foi salva");
  });
});
