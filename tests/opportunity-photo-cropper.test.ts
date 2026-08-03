// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as typeof globalThis & { React: typeof React }).React = React;
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { pdfState } = vi.hoisted(() => ({
  pdfState: { error: null as Error | null }
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: pdfState.error
      ? Promise.reject(pdfState.error)
      : Promise.resolve({
          getPage: async () => ({
            getViewport: () => ({ width: 600, height: 450 }),
            render: () => ({ promise: Promise.resolve() })
          })
        }),
    destroy: async () => undefined
  })
}));

import { PdfPhotoCropper } from "@/components/opportunities/PdfPhotoCropper";

let container: HTMLDivElement;
let root: Root;
let pointerCaptured = false;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function renderCropper(props: {
  studyId: string;
  itemId: string;
  sourcePage: number;
  initialPhotoUrl?: string | null;
}) {
  return act(async () => {
    root.render(createElement(PdfPhotoCropper, props));
  });
}

function selectCrop() {
  const canvas = container.querySelector("canvas")!;
  Object.defineProperty(canvas, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ left: 0, top: 0, width: 600, height: 450, right: 600, bottom: 450, x: 0, y: 0, toJSON() {} })
  });
  return act(async () => {
    canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: 10, clientY: 20 }));
    canvas.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 130, clientY: 100 }));
    canvas.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 130, clientY: 100 }));
  });
}

beforeEach(() => {
  pdfState.error = null;
  pointerCaptured = false;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob(["png"], { type: "image/png" }));
  });
  Object.defineProperties(HTMLCanvasElement.prototype, {
    setPointerCapture: { configurable: true, value: () => { pointerCaptured = true; } },
    hasPointerCapture: { configurable: true, value: () => pointerCaptured },
    releasePointerCapture: { configurable: true, value: () => { pointerCaptured = false; } }
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PdfPhotoCropper identity state", () => {
  it("reseta selecao e preview quando item/pagina/URL mudam", async () => {
    await renderCropper({
      studyId: "batch-1",
      itemId: "item-1",
      sourcePage: 3,
      initialPhotoUrl: "/api/opportunities/items/item-1/photo"
    });
    await flush();
    await selectCrop();
    expect((container.querySelector("button") as HTMLButtonElement).disabled).toBe(false);

    await renderCropper({
      studyId: "batch-1",
      itemId: "item-2",
      sourcePage: 4,
      initialPhotoUrl: "/api/opportunities/items/item-2/photo"
    });
    await flush();

    expect((container.querySelector("button") as HTMLButtonElement).disabled).toBe(true);
    const preview = container.querySelector("img") as HTMLImageElement;
    expect(preview.getAttribute("src")).toMatch(/^\/api\/opportunities\/items\/item-2\/photo\?rev=\d+$/);
  });

  it("envia frame renderizado e renova preview em memoria sem mudar photoUrl persistida", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      photoUrl: "/api/opportunities/items/item-1/photo",
      photoStatus: "confirmed"
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await renderCropper({ studyId: "batch-1", itemId: "item-1", sourcePage: 3 });
    await flush();
    await selectCrop();

    await act(async () => {
      (container.querySelector("button") as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(Object.fromEntries(form.entries())).toMatchObject({
      page: "3",
      x: "10",
      y: "20",
      width: "120",
      height: "80",
      pageWidth: "600",
      pageHeight: "450",
      renderScale: "1.5"
    });
    expect((container.querySelector("img") as HTMLImageElement).getAttribute("src"))
      .toMatch(/^\/api\/opportunities\/items\/item-1\/photo\?rev=\d+$/);
  });

  it("ignora falha de confirmacao que termina depois da troca de item", async () => {
    let finishRequest!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => {
      finishRequest = resolve;
    })));
    await renderCropper({ studyId: "batch-1", itemId: "item-1", sourcePage: 3 });
    await flush();
    await selectCrop();

    await act(async () => {
      (container.querySelector("button") as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await renderCropper({ studyId: "batch-1", itemId: "item-2", sourcePage: 4 });
    await act(async () => {
      finishRequest(new Response(JSON.stringify({ ok: false, error: "falha antiga" }), {
        status: 500,
        headers: { "content-type": "application/json" }
      }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain("falha antiga");
  });

  it("mostra erro fixo em portugues e registra detalhe tecnico do PDF", async () => {
    pdfState.error = new Error("worker secret detail");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await renderCropper({ studyId: "batch-1", itemId: "item-1", sourcePage: 3 });
    await flush();

    expect(container.textContent).toContain("Nao foi possivel carregar a pagina do PDF.");
    expect(container.textContent).not.toContain("worker secret detail");
    expect(consoleError).toHaveBeenCalledWith(
      "Falha tecnica ao renderizar pagina do PDF.",
      expect.objectContaining({ message: "worker secret detail" })
    );
  });
});
