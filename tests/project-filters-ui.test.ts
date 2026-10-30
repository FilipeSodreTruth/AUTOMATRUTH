// @vitest-environment happy-dom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProjectsBoard } from '@/components/ProjectsBoard';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const ana = { id: 'a', name: 'Ana', email: 'ana@test.com' };
const bia = { id: 'b', name: 'Bia', email: 'bia@test.com' };
const base = {
  erp: 'bling' as const, description: null, ownerLabel: 'Ana', isOwner: false,
  archived: false, deleted: false, updatedAt: '2026-10-30T12:00:00Z', total: 0,
  pending: 0, generated: 0, prohibited: 0, baseOnly: true, requiresFullImageSet: true,
  imageSet: 'padrao', participants: [ana]
};
let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ProjectsBoard, {
    cards: [
      { ...base, id: '1', name: 'Ração Bling', participants: [ana, bia], archived: true },
      { ...base, id: '2', name: 'Outra loja' },
      { ...base, id: '3', name: 'Ração Olist', erp: 'olist', participants: [bia] }
    ],
    trash: [{ ...base, id: '4', name: 'Ração excluída', deleted: true, participants: [bia] }],
    currentProjectId: '', showOwner: true, viewerIsAdmin: true, viewerIsCliente: false, viewerRole: 'admin'
  })));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
function titles() { return [...container.querySelectorAll('h3')].map(n => n.textContent); }
async function click(text: string) {
  const button = [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text));
  expect(button).toBeDefined(); await act(async () => button!.click());
}
it('combina busca e colaborador, preserva filtros ao trocar ERP e permite limpar', async () => {
  const select = container.querySelector<HTMLSelectElement>('#project-person')!;
  expect(select).not.toBeNull();
  await act(async () => { select.value = 'b'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(titles()).toEqual(['Ração Bling', 'Ração excluída']);
  const search = container.querySelector<HTMLInputElement>('#project-search')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, ' RACAO ');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(titles()).toEqual(['Ração Bling', 'Ração excluída']);
  await click('Projetos Olist');
  expect(titles()).toEqual(['Ração Olist']);
  expect(select.value).toBe('b'); expect(search.value).toBe(' RACAO ');
  expect(select.options).toHaveLength(3);
  await click('Limpar filtros');
  expect(search.value).toBe(''); expect(select.value).toBe('');
  await click('Projetos Bling');
  expect(titles()).toEqual(['Ração Bling', 'Outra loja', 'Ração excluída']);
});
it('distingue nenhum resultado de uma aba vazia e anuncia contagem', async () => {
  const search = container.querySelector<HTMLInputElement>('#project-search')!;
  expect(search).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'inexistente');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(titles()).toEqual([]);
  expect(container.textContent).toContain('Nenhum projeto corresponde');
  expect(container.querySelector('[aria-live="polite"]')?.textContent).toContain('0 de 2');
});
