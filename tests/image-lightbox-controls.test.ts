// @vitest-environment happy-dom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImageLightbox } from '@/components/ImageLightbox';
import { ProductImagesPanel } from '@/components/ProductImagesPanel';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/feature-flags', () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: false }));
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const dialog = () => document.querySelector('[role="dialog"][aria-label="Foto ampliada"]');

it('permite clicar e escrever no motivo da recusa sem abrir a foto, inclusive na área ao redor do campo', async () => {
  await act(async () => root.render(createElement(React.Fragment, null,
    createElement(ImageLightbox),
    createElement(ProductImagesPanel, {
      productId: 'p', imageSet: 'moveis', productName: 'Balcão', categories: [], currentCategoryId: null,
      manualReferenceMode: false, manualReferencePhoto1Url: null, manualReferencePhoto2Url: null,
      images: [{ slot: '6-moveis-acabamento', label: null, status: 'pending_review', publicUrl: 'https://example.com/acabamento.jpg', updatedAt: '2026-11-17T12:00:00Z' }],
    }),
  )));
  const reject = container.querySelector<HTMLButtonElement>('button[title^="Rejeitar"]')!;
  await act(async () => reject.click());
  const textarea = container.querySelector('textarea')!;
  // A célula também pode ser um gatilho de galeria: a área inteira do formulário fica protegida.
  textarea.closest('[data-lightbox-group] > *')!.setAttribute('data-lightbox-trigger', 'true');
  expect(textarea).not.toBeNull();
  await act(async () => { textarea.focus(); textarea.click(); });
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(textarea);
  await act(async () => textarea.closest<HTMLElement>('[data-lightbox-ignore]')!.click());
  expect(dialog()).toBeNull();
  const photo = container.querySelector<HTMLAnchorElement>('a[href="https://example.com/acabamento.jpg"]')!;
  await act(async () => photo.click());
  expect(dialog()).not.toBeNull();
});

it.each(['input', 'textarea', 'select', 'editable'])('ignora %s em qualquer galeria e mantém o clique na célula da imagem', async kind => {
  const field = kind === 'editable' ? createElement('div', { contentEditable: true, suppressContentEditableWarning: true }, createElement('span', null, 'Texto')) : createElement(kind);
  await act(async () => root.render(createElement(React.Fragment, null,
    createElement(ImageLightbox),
    createElement('div', { 'data-lightbox-group': true },
      createElement('div', { id: 'cell', 'data-lightbox-trigger': true }, createElement('img', { src: 'https://example.com/produto.jpg', alt: 'Produto' }), field)),
  )));
  const target = container.querySelector<HTMLElement>(kind === 'editable' ? '[contenteditable] span' : kind)!;
  await act(async () => target.click());
  expect(dialog()).toBeNull();
  await act(async () => container.querySelector<HTMLElement>('#cell')!.click());
  expect(dialog()).not.toBeNull();
});
