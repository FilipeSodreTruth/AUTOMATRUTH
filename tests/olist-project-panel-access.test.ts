// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OlistProjectPanel } from "@/components/OlistProjectPanel";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({
      ok: true,
      configured: true,
      connected: true,
      refreshExpired: true,
      accountName: "Loja Tiny"
    })
  })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("OlistProjectPanel sem permissao de gerenciamento", () => {
  it("mostra somente o status mesmo quando a conexao ja esta configurada", async () => {
    await act(async () => {
      root.render(createElement(OlistProjectPanel, { showCredentials: false }));
    });

    expect(container.textContent).toContain("Conectado · Loja Tiny");
    expect(container.querySelector('a[href*="/api/olist/oauth/start"]')).toBeNull();
    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Desconectar"))).toBe(false);
  });
});
