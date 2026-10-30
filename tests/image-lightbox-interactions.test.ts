// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ImageLightbox } from "@/components/ImageLightbox";
import { OwnImagesPanel } from "@/components/OwnImagesPanel";
import { imageThumb } from "@/lib/image-thumb";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
let container: HTMLDivElement, root: Root;
const urls = ["https://storage.example/storage/v1/object/public/photos/ref1.jpg", "https://storage.example/storage/v1/object/public/photos/ref2.jpg"];
beforeEach(() => {
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const dialog = () => container.querySelector('[role="dialog"]');
async function render(children: React.ReactNode) { await act(async () => root.render(createElement(React.Fragment, {}, children, createElement(ImageLightbox)))); }
async function click(element: Element) { await act(async () => (element as HTMLElement).click()); }
it("amplia a referência arrastável usando a URL original e navega entre fotos", async () => {
  await render(createElement(OwnImagesPanel, { productId: "p", endpoint: "ai-reference-images", initial: urls, embedded: true }));
  await click(container.querySelector('[draggable="true"]')!);
  expect(dialog()).not.toBeNull();
  expect(dialog()!.querySelectorAll("img")[1].getAttribute("src")).toBe(urls[0]);
  expect(dialog()!.querySelector("img")!.getAttribute("src")).toBe(imageThumb(urls[0], 1200));
  await click(container.querySelector('[aria-label="Próxima foto (seta direita)"]')!);
  expect(dialog()!.querySelectorAll("img")[1].getAttribute("src")).toBe(urls[1]);
});
it("clique no campo de recusa e nos demais controles não abre a foto", async () => {
  await render(createElement("div", { "data-lightbox-group": true }, createElement("div", {},
    createElement("img", { src: urls[0] }), createElement("textarea", { "aria-label": "Motivo" }),
    createElement("input"), createElement("select"), createElement("div", { contentEditable: true }), createElement("p", {}, "Ideia"))));
  for (const control of container.querySelectorAll('textarea,input,select,[contenteditable],p')) { await click(control); expect(dialog()).toBeNull(); }
});
it("continua abrindo a imagem propriamente dita dentro do cartão", async () => {
  await render(createElement("div", { "data-lightbox-group": true }, createElement("div", {}, createElement("img", { src: urls[0] }))));
  await click(container.querySelector("img")!); expect(dialog()).not.toBeNull();
});
it("remove sem abrir o visualizador e mantém links de download", async () => {
  const remove = vi.fn();
  await render(createElement("div", { "data-lightbox-group": true }, createElement("div", { draggable: true },
    createElement("img", { src: urls[0] }), createElement("button", { onClick: remove }, "Remover"), createElement("a", { href: urls[0], download: true }, "Baixar"))));
  await click(container.querySelector("button")!); expect(remove).toHaveBeenCalledOnce(); expect(dialog()).toBeNull();
  await click(container.querySelector("a")!); expect(dialog()).toBeNull();
});

it('envia referências separadas e conserva a primeira foto quando a segunda falha', async () => {
  const requests: string[][] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    requests.push(((init.body as FormData).getAll('files') as File[]).map(file => file.name));
    return requests.length === 1
      ? new Response(JSON.stringify({ ok: true, images: [urls[0]] }))
      : new Response(JSON.stringify({ ok: false, error: 'Interrompido' }), { status: 400 });
  });
  await render(createElement(OwnImagesPanel, { productId: 'p', endpoint: 'ai-reference-images', initial: [], embedded: true }));
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [new File(['a'], 'a.jpg', { type: 'image/jpeg' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  expect(requests).toEqual([['a.jpg'], ['b.jpg']]);
  expect(container.querySelector('[data-lightbox-src]')?.getAttribute('data-lightbox-src')).toBe(urls[0]);
  expect(container.textContent).toMatch(/b.jpg.*1.*enviada/);
});
