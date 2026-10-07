// @vitest-environment happy-dom
import React, { act, createElement, Suspense, use, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductsView } from "@/components/products/ProductsView";

const router = vi.hoisted(() => ({ push: (_href: string) => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({
  default: ({ href, children, onNavigate, prefetch: _prefetch, ...props }: any) =>
    createElement("a", {
      ...props, href,
      onClick: (event: React.MouseEvent) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate?.({ preventDefault() {} });
      }
    }, children)
}));

type Route = { view: "list" | "sheet"; content: string };
let finishNavigation: (route: Route) => void;

// A route change suspends until its server response is released. React keeps
// the previous view mounted while the real transition is pending.
function TestRouter({ initialView }: { initialView: Route["view"] }) {
  const [response, setResponse] = useState<Promise<Route> | null>(null);
  router.push = () => setResponse(new Promise<Route>((resolve) => { finishNavigation = resolve; }));
  return createElement(Suspense, { fallback: "Initial loading" },
    createElement(TestRoute, { response, initialView }));
}

function TestRoute({ response, initialView }: { response: Promise<Route> | null; initialView: Route["view"] }) {
  const route = response ? use(response) : { view: initialView, content: "Existing products" };
  return createElement(ProductsView, { view: route.view,
    children: createElement("input", { "aria-label": "Existing editor", defaultValue: route.content }) });
}

describe("Products view navigation feedback", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it.each([
    ["list", "/products?view=sheet", "sheet", "Carregando planilha", "Tipo de produto"],
    ["sheet", "/products", "list", "Carregando lista", "Produto"]
  ] as const)("shows the destination preview during %s navigation and clears it on completion", async (initialView, href, nextView, announcement, heading) => {
    await act(async () => root.render(createElement(TestRouter, { initialView })));
    const editor = container.querySelector("input")!;
    editor.value = "Preserved edit";
    const link = container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
    await act(async () => link.click());

    expect(link.getAttribute("aria-busy")).toBe("true");
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector('[role="status"]')?.textContent).toContain(announcement);
    expect(container.querySelector('[data-products-preview]')?.textContent).toContain(heading);
    expect(editor.closest("[hidden]")).not.toBeNull();
    expect(editor.isConnected).toBe(true);
    expect(editor.value).toBe("Preserved edit");

    await act(async () => finishNavigation({ view: nextView, content: "Loaded products" }));
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[data-products-preview]')).toBeNull();
    expect(container.querySelector("input")?.closest("[hidden]")).toBeNull();
    expect(container.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(href);
  });

  it("keeps the current content visible for a modified link click", async () => {
    await act(async () => root.render(createElement(TestRouter, { initialView: "list" })));
    await act(async () => {
      container.querySelector('a[href="/products?view=sheet"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true })
      );
    });
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector("input")?.closest("[hidden]")).toBeNull();
  });
});
