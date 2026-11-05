// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { ProductsViewTabs } from "@/components/products/ProductsViewTabs";

it("navega na mesma guia uma única vez e mostra que está abrindo a lista", async () => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); push.mockClear();
  const container = document.createElement("div"); const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(ProductsViewTabs, { view: "sheet" })));
    const list = [...container.querySelectorAll("button")].find(b => b.textContent === "Lista")!;
    expect(list).toBeTruthy();
    const cancel = (event: Event) => event.preventDefault();
    window.addEventListener("catalog:before-navigate", cancel);
    await act(async () => list.click());
    expect(push).not.toHaveBeenCalled();
    expect(list.disabled).toBe(false);
    window.removeEventListener("catalog:before-navigate", cancel);
    await act(async () => { for (let n = 0; n < 20; n++) list.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })); });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/products");
    expect(container.textContent).toContain("Abrindo lista…");
    expect(container.querySelector("a")).toBeNull();
    await act(async () => root.render(createElement(ProductsViewTabs, { view: "list" })));
    const sheet = [...container.querySelectorAll("button")].find(b => b.textContent === "Planilha")!;
    expect(sheet.disabled).toBe(false);
    await act(async () => sheet.click());
    expect(push).toHaveBeenLastCalledWith("/products?view=sheet");
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
