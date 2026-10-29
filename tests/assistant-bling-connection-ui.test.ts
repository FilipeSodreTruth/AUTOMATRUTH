// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OfficialBlingConnection, type OfficialBlingStatus } from "@/components/assistant/OfficialBlingConnection";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
const empty: OfficialBlingStatus = { connected: false, needsReconnect: false, connectedAt: null };
afterEach(async () => { if (root) await act(async () => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/assistente"); });
async function render(status = empty) {
  const container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(React.createElement(OfficialBlingConnection, { projectId: "p & 1", initialStatus: status })));
  return container;
}
it("inicia autorização do projeto explícito e mantém ação pendente até redirecionar", async () => {
  let finish!: (r: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const c = await render();
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(fetcher).toHaveBeenCalledWith("/api/assistant/bling-mcp/start?projectId=p%20%26%201", { method: "POST" });
  expect(c.querySelector("button")!.disabled).toBe(true);
  expect(c.textContent).toContain("Abrindo Bling");
  await act(async () => finish(new Response(JSON.stringify({ authorizationUrl: "https://mcp.bling.com.br/authorize?state=safe" }))));
  expect(assign).toHaveBeenCalledWith("https://mcp.bling.com.br/authorize?state=safe");
});
it("recusa redirecionamento de outra origem e não mostra detalhes do servidor", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ authorizationUrl: "https://evil.example/?token=secret" }))));
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const c = await render();
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(assign).not.toHaveBeenCalled();
  expect(c.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível conectar");
  expect(c.textContent).not.toContain("secret");
  expect(c.querySelector("button")!.disabled).toBe(false);
});
it("desconecta somente o assistente e confirma a mudança", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ connected: false, needsReconnect: false, connectedAt: null })));
  vi.stubGlobal("fetch", fetcher);
  const c = await render({ connected: true, needsReconnect: false, connectedAt: "2026-10-29" });
  expect(c.textContent).toContain("Bling conectado ao assistente");
  expect(c.querySelector("button")?.textContent).toContain("Desconectar Bling do assistente");
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(fetcher).toHaveBeenCalledWith("/api/assistant/bling-mcp?projectId=p%20%26%201", { method: "DELETE" });
  expect(c.textContent).toContain("Bling desconectado do assistente");
  expect(c.querySelector("button")?.textContent).toContain("Conectar Bling ao assistente");
});
it("mantém conexão quando desconectar falha sem expor erro bruto", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("secret provider error", { status: 500 })));
  const c = await render({ ...empty, connected: true });
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(c.textContent).toContain("Bling conectado ao assistente");
  expect(c.textContent).toContain("Não foi possível desconectar");
  expect(c.textContent).not.toContain("secret");
});
it("exibe reconexão e consome aviso de retorno uma única vez sem refletir parâmetros", async () => {
  window.history.replaceState(null, "", "/assistente?blingMcp=error&projectId=p");
  const c = await render({ ...empty, needsReconnect: true });
  expect(c.textContent).toContain("Reconectar Bling ao assistente");
  expect(c.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível concluir");
  expect(window.location.search).toBe("?projectId=p");
});
it("confirma retorno autorizado sem mostrar URL ou tokens", async () => {
  window.history.replaceState(null, "", "/assistente?blingMcp=connected");
  const c = await render({ ...empty, connected: true });
  expect(c.querySelector('[role="status"]')?.textContent).toContain("Bling conectado ao assistente");
  expect(window.location.search).toBe("");
});
it("identifica desconexão pendente mesmo quando a conexão precisa ser renovada", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const c = await render({ ...empty, needsReconnect: true });
  const disconnect = Array.from(c.querySelectorAll("button")).find(button => button.textContent?.includes("Desconectar"))!;
  await act(async () => disconnect.click());
  expect(c.textContent).toContain("Desconectando…");
  expect(c.textContent).not.toContain("Abrindo Bling");
  expect(Array.from(c.querySelectorAll("button")).every(button => button.disabled)).toBe(true);
  await act(async () => finish(new Response(null, { status: 204 })));
});
it("descreve a restrição do assistente sem prometer permissões limitadas na autorização", async () => {
  const c = await render();
  expect(c.textContent).toContain("O assistente só executa consultas");
  expect(c.textContent).toContain("Confira as permissões exibidas pelo Bling antes de autorizar");
  expect(c.textContent).not.toContain("Conexão oficial · Somente consulta");
});
