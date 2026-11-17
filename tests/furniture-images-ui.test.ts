// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductImagesPanel, type ProductImageItem } from "@/components/ProductImagesPanel";
import { ProductImagesSection } from "@/components/ProductImagesSection";
import { ProjectsBoard } from "@/components/ProjectsBoard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: true }));
const furnitureSlots = ["1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial", "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento"];
const standardSlots = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];
const imagesFor = (slots: string[], status = "approved"): ProductImageItem[] => slots.map(slot => ({ slot, label: null, status, publicUrl: `https://example.com/${slot}.jpg`, updatedAt: "2026-11-17T12:00:00Z" }));
const panelProps = { productId: "p1", productName: "Mesa", images: [], categories: [], currentCategoryId: null, manualReferenceMode: false, manualReferencePhoto1Url: null, manualReferencePhoto2Url: null };
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, images: imagesFor(furnitureSlots) }))));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function renderPanel(props: Record<string, unknown> = {}) {
  await act(async () => root.render(createElement(ProductImagesPanel, { ...panelProps, imageSet: "moveis", ...props } as Parameters<typeof ProductImagesPanel>[0])));
}
function button(label: string) { return [...container.querySelectorAll("button")].find(b => b.textContent?.includes(label))!; }

describe("seis imagens de Móveis", () => {
  it.each([4, 8])("mantém a meta de Móveis em seis com requiredPhotoCount %i", async (requiredPhotoCount) => {
    await renderPanel({ requiredPhotoCount, images: imagesFor(furnitureSlots) });
    expect(container.textContent).toContain("6/6 aprovadas");
    expect(container.textContent).not.toContain("As 4 imagens base");
  });
  it("mostra seis posições e continua atualizando quando só quatro fotos de outro conjunto existem", async () => {
    await renderPanel({ images: imagesFor(standardSlots), referenceSlotsEnabled: true, manualReferenceMode: true });
    expect(container.querySelector('[data-lightbox-group]')?.children).toHaveLength(6);
    expect(container.textContent).toContain("0/6 aprovadas");
    expect(container.textContent).toContain("as 6 ficarem prontas");
    expect(container.textContent).not.toContain("Avaliações");
    expect(container.textContent).not.toContain("Referência 1");
    expect(container.textContent).not.toContain("Tabela de medidas");
  });
  it("para o polling quando as seis fotos estão prontas e ignora tabela e referências antigas", async () => {
    await renderPanel({ images: [...imagesFor(furnitureSlots), ...imagesFor(["tabela-medidas", "5-referencia-1", "6-referencia-2"])], referenceSlotsEnabled: true });
    expect(container.textContent).toContain("6/6 aprovadas");
    expect(container.textContent).not.toContain("Atualizando sozinho");
    expect(container.querySelectorAll('img')).toHaveLength(6);
    expect(container.textContent).not.toContain("Tabela de medidas");
  });
  it("mantém polling enquanto a sexta posição está apenas na fila", async () => {
    await renderPanel({ images: [...imagesFor(furnitureSlots.slice(0, 5)), ...imagesFor(furnitureSlots.slice(5), "queued").map(i => ({ ...i, publicUrl: null }))] });
    expect(container.textContent).toContain("5/6 aprovadas");
    expect(container.textContent).toContain("Atualizando sozinho");
  });
  it("reduz o total exigido ao descartar uma das seis posições", async () => {
    await renderPanel({ images: [...imagesFor(furnitureSlots.slice(0, 5)), ...imagesFor(furnitureSlots.slice(5), "discarded")] });
    expect(container.textContent).toContain("5/5 aprovadas");
    expect(container.textContent).not.toContain("Atualizando sozinho");
  });
  it("aprova em lote as seis posições sem aprovar fotos do outro conjunto", async () => {
    await renderPanel({ images: [...imagesFor(furnitureSlots, "pending_review"), ...imagesFor(standardSlots, "pending_review")] });
    await act(async () => button("Aprovar todas").click());
    const slots = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(String(init?.body)).slot);
    expect(slots).toEqual(furnitureSlots);
    expect(container.textContent).toContain("6/6 aprovadas");
  });
  it.each([undefined, "roupa"])("preserva as quatro posições do conjunto %s", async (imageSet) => {
    await renderPanel({ imageSet, images: imagesFor(standardSlots) });
    expect(container.querySelector('[data-lightbox-group]')?.children).toHaveLength(4);
    expect(container.textContent).toContain("4/4 aprovadas");
    expect(container.textContent).not.toContain("Atualizando sozinho");
  });
  it("não oferece baixar fotos de Móveis num produto que voltou ao conjunto Padrão", async () => {
    await renderPanel({ imageSet: "padrao", images: imagesFor(furnitureSlots) });
    expect(button("Baixar todas").disabled).toBe(true);
    expect(container.textContent).toContain("0/4 aprovadas");
  });
  it("repassa o conjunto pela seção e informa seis imagens na liberação", async () => {
    await act(async () => root.render(createElement(ProductImagesSection, {
      ...panelProps, imageSet: "moveis", showReference: false, referenceInitialUrl: "https://example.com/ref.jpg", referencePhotos: [], referenceSelected: [], hasGallery: true,
      galleryImages: imagesFor(furnitureSlots), ownInitial: [], useOwnInitial: false, imageGenApproved: true, readyForImages: true,
      aiReferenceSource: "announcement", aiReferenceInitial: [], imageGenError: null, plainPrintMode: false, sensitiveSceneLevel: 0
    } as Parameters<typeof ProductImagesSection>[0])));
    expect(container.textContent).toContain("gera as 6 imagens");
    expect(container.textContent).toContain("6/6 aprovadas");
    expect(container.textContent).not.toContain("as 4 imagens");
  });
});

const card = { id: "project1", name: "Mundi", erp: "bling" as const, description: null, ownerLabel: "Ana", isOwner: false, archived: false, deleted: false, updatedAt: "2026-11-17T12:00:00Z", total: 1, pending: 1, generated: 0, prohibited: 0, baseOnly: false, requiresFullImageSet: true, imageSet: "padrao" };
async function renderBoard(overrides: Partial<Parameters<typeof ProjectsBoard>[0]> = {}) {
  await act(async () => root.render(createElement(ProjectsBoard, { cards: [card], trash: [], currentProjectId: "", showOwner: true, viewerIsAdmin: true, viewerIsCliente: false, viewerRole: "admin", ...overrides })));
}
describe("escolha explícita do conjunto", () => {
  it("oferece três escolhas e envia Móveis ao projeto escolhido", async () => {
    await renderBoard();
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Conjunto de imagens de Mundi"]');
    expect(select).not.toBeNull();
    expect([...select!.options].map(o => o.value)).toEqual(["padrao", "roupa", "moveis"]);
    await act(async () => { select!.value = "moveis"; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fetch).toHaveBeenCalledWith("/api/projects/project1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ imageSet: "moveis" }) }));
  });
  it.each([
    { viewerIsAdmin: false, viewerIsCliente: false, isOwner: false, visible: false },
    { viewerIsAdmin: false, viewerIsCliente: true, isOwner: true, visible: false },
    { viewerIsAdmin: false, viewerIsCliente: false, isOwner: true, visible: true }
  ])("preserva acesso ao conjunto: %o", async ({ isOwner, visible, ...viewer }) => {
    await renderBoard({ ...viewer, cards: [{ ...card, isOwner }] });
    expect(Boolean(container.querySelector('select[aria-label="Conjunto de imagens de Mundi"]'))).toBe(visible);
  });
});
