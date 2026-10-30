// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MarketScanPanel } from "@/components/opportunities/MarketScanPanel";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("oferece um único comando por rodada que faz login antes da busca", async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, token: "token-de-teste" }))));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(MarketScanPanel, { isAdmin: false, scans: [{ id: "b1", name: "Rodada", createdAt: "2026-10-20T12:00:00Z", total: 1, pendentes: 1, comConcorrentes: 0 }] })));
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Gerar comando")!;
    await act(async () => button.click());
    const commands = Array.from(container.querySelectorAll("code")).map((c) => c.textContent).filter((s) => s?.startsWith("npm run"));
    expect(commands).toEqual([`npm run market-scan -- --base-url ${window.location.origin} --token token-de-teste --batch b1 --intervalo 20`]);
    expect(container.textContent).toMatch(/Enter/i);
    expect(container.textContent).not.toMatch(/7 minutos|sem janela|--login/);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
