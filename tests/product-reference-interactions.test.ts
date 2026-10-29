// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProductImagesPanel, type ProductImageItem } from "@/components/ProductImagesPanel";
import { ImageLightbox } from "@/components/ImageLightbox";
let container: HTMLDivElement, root: Root, images: ProductImageItem[];
const fetchMock = vi.fn(), photo = "https://cdn/ref.jpg";
const image = (slot: string, status = "generating"): ProductImageItem => ({ slot, status, label: "Referência", publicUrl: null, styleReferenceUrl: photo, updatedAt: new Date().toISOString() });
beforeEach(() => {
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  images = [image("5-referencia-1"), image("6-referencia-2")]; fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, options?: RequestInit) => {
    const body = typeof options?.body === "string" ? JSON.parse(options.body) : {};
    if (options?.method === "PATCH") images = images.map(i => i.slot === body.slot ? { ...i, status: body.status } : i);
    if (String(_url).endsWith("manual-reference-photo")) { images = images.map(i => i.slot === "5-referencia-1" ? { ...i, status: "queued", styleReferenceUrl: body.url } : i); return new Response(JSON.stringify({ ok: true, manualReferencePhoto1Url: body.url })); }
    return new Response(JSON.stringify({ ok: true, images }));
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function mount(manualReferenceMode = false) {
  await act(async () => root.render(createElement(React.Fragment, {}, createElement(ProductImagesPanel, { productId: "p1", images, referenceSlotsEnabled: true, categories: [{ id: "cat", name: "Lavanderia", needsExtraPhotos: true, referencePhoto1Url: photo, referencePhoto2Url: photo }], currentCategoryId: "cat", manualReferenceMode, manualReferencePhoto1Url: photo, manualReferencePhoto2Url: photo }), createElement(ImageLightbox))));
}
const card = (slot = "5-referencia-1") => container.querySelector<HTMLElement>(`[data-image-slot="${slot}"]`)!;
const button = (text: string, within: HTMLElement = container) => [...within.querySelectorAll("button")].find(b => b.textContent?.includes(text))!;
async function click(element: HTMLElement) { await act(async () => element.click()); }
it.each([false, true])("cancela somente a referência atual e mantém a troca disponível (manual=%s)", async manual => {
  await mount(manual); await click(button("Cancelar geração", card()));
  expect(fetchMock).toHaveBeenCalledWith("/api/products/p1/images", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ slot: "5-referencia-1", status: "cancelled", reason: "" }) }));
  expect(card().textContent).toContain("Geração cancelada"); expect(card("6-referencia-2").textContent).toContain("Cancelar geração");
  expect(card().querySelector('input[type="file"]')).not.toBeNull(); expect(card().textContent).toContain("Trocar referência");
});
it("mostra erro de cancelamento sem fingir que a geração parou", async () => {
  await mount(); fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: "Sem acesso" }), { status: 403 }));
  await click(button("Cancelar geração", card())); expect(container.textContent).toContain("Sem acesso"); expect(card().textContent).toContain("Cancelar geração");
});
it("troca por link durante a geração sem mudar a categoria nem o outro slot", async () => {
  await mount(); await click(button("Colar link", card())); const input = card().querySelector<HTMLInputElement>('input[placeholder="https://..."]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "https://cdn/nova.jpg"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(container.querySelector('[role="dialog"]')).toBeNull(); await click(button("Salvar link", card()));
  expect(fetchMock).toHaveBeenCalledWith("/api/products/p1/manual-reference-photo", expect.objectContaining({ body: JSON.stringify({ slot: 1, url: "https://cdn/nova.jpg", replaceReference: true }) }));
  expect(container.querySelector<HTMLSelectElement>("select")!.value).toBe("cat"); expect(card("6-referencia-2").textContent).toContain("Gerando");
});
it("permite digitar o motivo de recusa sem abrir a imagem", async () => {
  images[0] = { ...images[0], status: "pending_review", publicUrl: "https://cdn/gerada.jpg" };
  await mount(); const reject = card().querySelector<HTMLButtonElement>('button[title^="Rejeitar"]')!; await click(reject);
  const textarea = card().querySelector<HTMLTextAreaElement>("textarea")!; await click(textarea);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Outro ângulo"); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(textarea.value).toBe("Outro ângulo"); expect(container.querySelector('[role="dialog"]')).toBeNull();
  await click(button("Corrigir", card())); expect(fetchMock).toHaveBeenCalledWith("/api/products/p1/images", expect.objectContaining({ body: JSON.stringify({ slot: "5-referencia-1", status: "rejected", reason: "Outro ângulo", referenceSlot: "" }) }));
});

it("mantém o cancelamento disponível após recusar uma ideia sem categoria", async () => {
  images[0] = { ...images[0], status: "rejected", ideaBrief: JSON.stringify({ texto: "Outra cena" }), styleReferenceUrl: null };
  await act(async () => root.render(createElement(ProductImagesPanel, { productId: "p1", images: [images[0]], referenceSlotsEnabled: true, categories: [], currentCategoryId: null, manualReferenceMode: false, manualReferencePhoto1Url: null, manualReferencePhoto2Url: null })));
  expect(card().textContent).toContain("Cancelar geração"); expect(card().textContent).toContain("Outra cena");
  await click(button("Cancelar geração", card())); expect(card().textContent).toContain("Geração cancelada");
});
