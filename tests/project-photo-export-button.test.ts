// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectsBoard } from "@/components/ProjectsBoard";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

const card = {
  id: "p1", name: "Mercadão da Ração", erp: "bling" as const, description: null,
  ownerLabel: "Pedro", isOwner: false, archived: false, deleted: false,
  updatedAt: "2026-10-07T12:00:00.000Z", total: 30, pending: 0, generated: 30,
  prohibited: 0, baseOnly: false, imageSet: "padrao", requiresFullImageSet: true
};
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, project: { requiresFullImageSet: false } }))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(overrides: Partial<Parameters<typeof ProjectsBoard>[0]> = {}) {
  await act(async () => {
    root.render(createElement(ProjectsBoard, {
      cards: [card], trash: [], currentProjectId: "", showOwner: true,
      viewerIsAdmin: true, viewerIsCliente: false, viewerRole: "admin", ...overrides
    }));
  });
}

function button(label: string) {
  const found = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes(label));
  expect(found, `Botão ${label}`).toBeDefined();
  return found!;
}

describe("liberação de fotos nos cards de projeto", () => {
  it("admin libera em um clique somente o projeto escolhido e vê o novo estado", async () => {
    await render({ cards: [card, { ...card, id: "p2", name: "Lua de Papel" }] });
    await act(async () => button("Liberar fotos atuais").click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/projects/p1", {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requiresFullImageSet: false })
    });
    expect(button("Fotos atuais liberadas").getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
    expect(button("Liberar fotos atuais")).toBeDefined();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("projeto já liberado mostra o estado correto e permite restabelecer a exigência", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ok: true, project: { requiresFullImageSet: true } })));
    await render({ cards: [{ ...card, requiresFullImageSet: false }] });
    const released = button("Fotos atuais liberadas");
    expect(released.title).toMatch(/exigir/i);
    await act(async () => released.click());
    expect(fetch).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ requiresFullImageSet: true }) }));
    expect(button("Liberar fotos atuais").getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    { viewerRole: "operador", viewerIsAdmin: false, viewerIsCliente: false },
    { viewerRole: "cliente", viewerIsAdmin: false, viewerIsCliente: true }
  ])("não oferece a alteração a donos sem perfil admin: %o", async (viewer) => {
    await render({ ...viewer, cards: [{ ...card, isOwner: true }] });
    expect(container.textContent).not.toContain("Liberar fotos atuais");
    expect(container.textContent).not.toContain("Fotos atuais liberadas");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("cadastro base não precisa do controle de fotos", async () => {
    await render({ cards: [{ ...card, baseOnly: true }] });
    expect(container.textContent).not.toContain("Liberar fotos atuais");
  });

  it("também oferece o controle em projetos Olist", async () => {
    await render({ cards: [{ ...card, erp: "olist" }] });
    await act(async () => button("Projetos Olist").click());
    expect(button("Liberar fotos atuais")).toBeDefined();
  });

  it("bloqueia cliques repetidos enquanto a gravação está pendente", async () => {
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockImplementation(() => new Promise<Response>(r => { resolve = r; }));
    await render();
    await act(async () => button("Liberar fotos atuais").click());
    const saving = button("Salvando");
    expect(saving.disabled).toBe(true);
    await act(async () => saving.click());
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => resolve(new Response(JSON.stringify({ ok: true, project: { requiresFullImageSet: false } }))));
    expect(button("Fotos atuais liberadas").disabled).toBe(false);
  });

  it("erro da API mantém a exigência e permite tentar de novo", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: "Sem permissão." }), { status: 403 }));
    await render();
    await act(async () => button("Liberar fotos atuais").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Sem permissão.");
    expect(button("Liberar fotos atuais").disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => button("Liberar fotos atuais").click());
    expect(button("Fotos atuais liberadas")).toBeDefined();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("falha de rede libera o botão para nova tentativa e informa o erro", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("Conexão indisponível."));
    await render();
    await act(async () => button("Liberar fotos atuais").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Conexão indisponível.");
    expect(button("Liberar fotos atuais").disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("recebe o estado atualizado da página após recarregamento", async () => {
    await render();
    expect(button("Liberar fotos atuais")).toBeDefined();
    await render({ cards: [{ ...card, requiresFullImageSet: false }] });
    expect(button("Fotos atuais liberadas")).toBeDefined();
  });
});
