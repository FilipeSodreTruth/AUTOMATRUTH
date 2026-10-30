// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectAssistant } from "@/components/assistant/ProjectAssistant";

Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => vi.unstubAllGlobals());
it("carrega histórico no projeto explícito e escapa respostas", async () => {
  const provider = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes("/conversations/c?")
            ? {
                conversation: { id: "c" },
                messages: [
                  {
                    id: "m",
                    role: "assistant",
                    content: '<script>alert("x")</script>',
                    evidence: [],
                  },
                ],
                comparisons: [],
              }
            : {
                conversations: [
                  { id: "c", title: "Consulta", updatedAt: "2026-10-29" },
                ],
              },
        ),
      ),
  );
  vi.stubGlobal("fetch", provider);
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(ProjectAssistant, {
        projectId: "p",
        projectName: "Projeto",
        accountName: "Conta",
        connected: true,
      }),
    );
  });
  expect(provider.mock.calls[0][0]).toContain("projectId=p");
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Abrir histórico"]')
      ?.click();
  });
  const button = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("Consulta"),
  );
  await act(async () => button?.click());
  expect(container.textContent).toContain('<script>alert("x")</script>');
  expect(container.querySelector("script")).toBeNull();
  expect(container.textContent).toContain("Conta");
  await act(async () => root.unmount());
});

it("permite escrever a primeira pergunta sem criar conversa antes", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ conversations: [] }))),
  );
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(ProjectAssistant, {
        projectId: "p",
        projectName: "Mega10",
        accountName: null,
        connected: true,
      }),
    ),
  );
  expect(
    container.querySelector(
      'textarea[aria-label="Pergunta sobre este projeto"]',
    ),
  ).not.toBeNull();
  expect(container.textContent).toContain("O que vamos conferir?");
  await act(async () => root.unmount());
});

it("cria a conversa no primeiro envio e mostra a pergunta enquanto aguarda", async () => {
  let finish: (response: Response) => void = () => {};
  const provider = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/messages"))
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    if (init?.method === "POST")
      return new Response(
        JSON.stringify({ conversation: { id: "new", title: "Nova conversa" } }),
      );
    if (url.includes("/conversations/new?"))
      return new Response(
        JSON.stringify({
          conversation: { id: "new", title: "Confira se o SKU" },
          messages: [
            { id: "u", role: "user", content: "Confira se o SKU" },
            { id: "a", role: "assistant", content: "Informe o código." },
          ],
          comparisons: [],
        }),
      );
    return new Response(JSON.stringify({ conversations: [] }));
  });
  vi.stubGlobal("fetch", provider);
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(ProjectAssistant, {
        projectId: "p",
        projectName: "Projeto",
        accountName: null,
        connected: true,
      }),
    ),
  );
  await act(async () =>
    Array.from(container.querySelectorAll("button"))
      .find((b) => b.textContent?.includes("Encontrar um produto"))
      ?.click(),
  );
  await act(async () =>
    container
      .querySelector("textarea")?.closest("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(container.querySelector("article")?.textContent).toBe(
    "Confira se o SKU",
  );
  expect(container.textContent).toContain("Conferindo suas informações");
  expect(container.querySelector("textarea")?.value).toBe("");
  expect(container.querySelector("textarea")?.disabled).toBe(false);
  expect(
    provider.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(2);
  const payload = JSON.parse(
    String(
      provider.mock.calls.find(([url]) => url.includes("/messages"))?.[1]?.body,
    ),
  );
  expect(payload.content).toBe("Confira se o SKU");
  expect(payload.requestId).toBeTruthy();
  await act(async () =>
    finish(new Response(JSON.stringify({ message: { id: "a" } }))),
  );
  expect(container.querySelectorAll("article")).toHaveLength(2);
  expect(container.textContent).toContain("Informe o código.");
  expect(container.textContent).not.toContain("Conferindo suas informações");
  await act(async () => root.unmount());
});

it("mostra aplicativo próprio separado da conexão Bling do projeto", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ conversations: [] }))));
  const container = document.createElement("div"), root = createRoot(container);
  await act(async () => root.render(React.createElement(ProjectAssistant, {
    projectId: "p", projectName: "Projeto", accountName: "Conta REST", connected: true,
  })));
  expect(container.querySelector('summary[aria-label^="Conexão Bling do assistente"]')?.textContent).toContain("Conectar Bling");
  expect(container.textContent).toContain("Salvar aplicativo de consulta");
  expect(container.textContent).not.toContain("Bling conectado ao assistente");
  await act(async () => root.unmount());
});

it("mantém o limite de consulta nas configurações sem repetir uma faixa no cabeçalho", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ conversations: [] }))));
  const container = document.createElement("div"), root = createRoot(container);
  await act(async () => root.render(React.createElement(ProjectAssistant, {
    projectId: "p", projectName: "Projeto", accountName: null, connected: false,
  })));
  expect(container.querySelector('details > div section')?.textContent).toContain("O assistente só executa consultas");
  expect(container.querySelector('details')?.open).toBe(false);
  expect(container.textContent).not.toContain("Somente consulta");
  await act(async () => root.unmount());
});
