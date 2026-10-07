// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductThumbnail } from "@/components/ProductThumbnail";

describe("miniaturas próximas da tela", () => {
  let root: Root;
  let container: HTMLDivElement;
  const observed = new Map<Element, IntersectionObserverCallback>();

  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(target: Element) { observed.set(target, this.callback); }
      disconnect() { for (const [target, cb] of observed) if (cb === this.callback) observed.delete(target); }
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    observed.clear();
    container.remove();
    vi.unstubAllGlobals();
  });
  async function render(srcs: string[]) {
    await act(async () => root.render(createElement("div", {}, ...srcs.map((src, index) => createElement(ProductThumbnail, { key: index, src, alt: "", className: "h-5 w-5" })))));
  }
  async function visible(index: number, isIntersecting = true) {
    await act(async () => {
      const img = container.querySelectorAll("img")[index];
      const callback = observed.get(img);
      expect(callback, "miniatura aguardando deve continuar observada").toBeTruthy();
      callback!([{
        target: img, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, time: 0,
        boundingClientRect: img.getBoundingClientRect(), intersectionRect: img.getBoundingClientRect(), rootBounds: null
      }], {} as IntersectionObserver);
    });
  }
  const loadedSources = () => Array.from(container.querySelectorAll("img[src]")).map((img) => img.getAttribute("src"));

  it("não define src fora da área visível e limita a duas solicitações", async () => {
    await render(["/a", "/b", "/c", "/d"]);
    expect(loadedSources()).toEqual([]);
    await visible(0);
    await visible(1);
    await visible(2);
    expect(loadedSources()).toEqual(["/a", "/b"]);
    await act(async () => container.querySelectorAll("img")[0].dispatchEvent(new Event("load")));
    expect(loadedSources()).toEqual(["/a", "/b", "/c"]);
  });

  it("libera a fila após erro e não solicita um original como fallback", async () => {
    await render(["/a", "/b", "/c"]);
    await visible(0); await visible(1); await visible(2);
    await act(async () => container.querySelectorAll("img")[0].dispatchEvent(new Event("error")));
    expect(loadedSources()).toEqual(["/b", "/c"]);
    expect(container.querySelector('[title="Miniatura indisponível"]')).toBeTruthy();
  });

  it("trocar a fonte ou desmontar cancela cargas antigas e preserva a fila", async () => {
    await render(["/a", "/b", "/c"]);
    await visible(0); await visible(1); await visible(2);
    await render(["/x"]);
    expect(loadedSources()).toEqual([]);
    await visible(0);
    expect(loadedSources()).toEqual(["/x"]);
  });

  it("cancela uma imagem que sai da tela enquanto aguarda e aceita a reentrada", async () => {
    await render(["/a", "/b", "/c", "/d"]);
    await visible(0); await visible(1); await visible(2);
    await visible(2, false);
    await visible(3);
    await act(async () => container.querySelectorAll("img")[0].dispatchEvent(new Event("load")));
    expect(loadedSources()).toEqual(["/a", "/b", "/d"]);
    await visible(2);
    await act(async () => container.querySelectorAll("img")[1].dispatchEvent(new Event("load")));
    expect(loadedSources()).toEqual(["/a", "/b", "/c", "/d"]);
  });
});
