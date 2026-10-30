import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ user: vi.fn(), project: vi.fn(), readonlyStatus: vi.fn(), blingStatus: vi.fn() }));
vi.mock('@/lib/session', () => ({ getSessionUser: mocks.user }));
vi.mock('@/lib/project-context', () => ({ getCurrentProject: mocks.project }));
vi.mock('@/lib/assistant/bling-readonly/auth', () => ({ getReadonlyBlingStatus: mocks.readonlyStatus }));
vi.mock('@/lib/bling-client', () => ({ getBlingConnectionStatus: mocks.blingStatus }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children, NavReopenButton: () => null }));
vi.mock('@/components/assistant/ProjectAssistant', () => ({ ProjectAssistant: () => null }));
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });
it('sem projeto ativo mantém o assistente aberto com caminho para selecionar projeto, sem consultar uma conta Bling', async () => {
  vi.stubGlobal('React', React);
  mocks.user.mockResolvedValue({ id: 'operator', role: 'operador' });
  mocks.project.mockResolvedValue(null);
  const { default: Page } = await import('@/app/assistente/page');
  const html = renderToStaticMarkup(await Page());
  expect(html).toContain('href="/projects"');
  expect(html).toContain('Abra um projeto');
  expect(mocks.readonlyStatus).not.toHaveBeenCalled();
  expect(mocks.blingStatus).not.toHaveBeenCalled();
});
it.each([[null, '/login'], [{ id: 'client', role: 'cliente' }, '/projects']])('preserva a restrição de acesso para %j', async (user, destination) => {
  mocks.user.mockResolvedValue(user);
  const { default: Page } = await import('@/app/assistente/page');
  await expect(Page()).rejects.toThrow(`redirect:${destination}`);
  expect(mocks.project).not.toHaveBeenCalled();
});
