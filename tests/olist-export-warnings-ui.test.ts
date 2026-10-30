// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OlistApiExportButton } from "@/components/OlistApiExportButton";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

it("exibe aviso de fotos sem contar como falha do cadastro e continua o lote", async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(JSON.stringify(!body
      ? { ok: true, connected: true, products: [{ id: "p1", name: "Base" }, { id: "p2", name: "Colchão" }] }
      : body.finalize ? { ok: true }
      : { ok: true, action: "updated", ...(body.productId === "p1" ? { warning: "Fotos da variação A1: HTTP 403" } : {}) }));
  });
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(OlistApiExportButton)));
    await act(async () => container.querySelector("button")!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Base: Fotos da variação A1: HTTP 403");
    expect(container.textContent).toContain("2 atualizado(s)");
    expect(container.textContent).toContain("0 com erro");
    expect(fetchMock.mock.calls.map(([, init]) => init?.body && JSON.parse(String(init.body))).filter(Boolean))
      .toEqual([{ productId: "p1", mode: "update" }, { productId: "p2", mode: "update" }, { finalize: true, applied: 2 }]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  }
});
