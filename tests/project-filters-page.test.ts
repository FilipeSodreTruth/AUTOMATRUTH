import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ findMany: vi.fn(), requests: vi.fn(), prices: vi.fn(), groupBy: vi.fn(), session: vi.fn(), board: vi.fn(() => null) }));
vi.mock('@/lib/prisma', () => ({ prisma: { project: { findMany: mocks.findMany }, reviewNote: { groupBy:mocks.requests }, marketplacePriceApproval: { findMany: mocks.prices }, productReview: { groupBy: mocks.groupBy } } }));
vi.mock('@/lib/session', () => ({ getSessionUser: mocks.session, isAdmin: (u: { role: string }) => u.role === 'admin', isCliente: (u: { role: string }) => u.role === 'cliente' }));
vi.mock('@/lib/project-context', () => ({ PROJECT_COOKIE: 'project', adoptLegacyProducts: vi.fn() }));
vi.mock('@/lib/client-account-db', () => ({ getUsageForUser: async () => null }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/components/ProjectsBoard', () => ({ ProjectsBoard: mocks.board }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: unknown }) => children }));
function findBoard(node: any): any {
  if (!node || typeof node !== 'object') return null;
  if (node.type === mocks.board) return node;
  return [node.props?.children].flat().map(findBoard).find(Boolean);
}
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('React', React); mocks.groupBy.mockResolvedValue([]); });
it.each(['operador', 'admin', 'cliente'])('carrega participantes mínimos sem ampliar acesso de %s', async role => {
  mocks.prices.mockResolvedValue([{projectId:"p",productReviewId:"prod",marketplace:"shopee",approvedAt:new Date(1),
    clientDecisions:[{createdAt:new Date(2),decision:"changes",priceCents:5000,comment:"Frete"}]}]);
  mocks.requests.mockResolvedValue([{projectId:"p",_count:2}]);
  mocks.session.mockResolvedValue({ id: 'viewer', role });
  const owner = { id: 'owner', name: 'Ana', email: 'ana@test.com' };
  const collaborator = { id: 'viewer', name: 'Bia', email: 'bia@test.com' };
  const project = { id: 'p', name: 'Loja', description: null, ownerId: owner.id, owner, collaborators: [{ user: collaborator }], erp: 'bling', archivedAt: null, deletedAt: null, updatedAt: new Date('2026-10-30'), baseOnly: false, requiresFullImageSet: true, imageSet: 'padrao' };
  mocks.findMany.mockResolvedValueOnce([project]).mockResolvedValueOnce([{ ...project, id: 'trash', deletedAt: new Date('2026-10-30') }]);
  const { default: Page } = await import('@/app/projects/page');
  const board = findBoard(await Page());
  expect(board.props.cards[0].clientRequests).toBe(role === 'cliente' ? 0 : 3);
  expect(mocks.prices).toHaveBeenCalledTimes(role === 'cliente' ? 0 : 1);
  if (role === 'cliente') expect(mocks.requests).not.toHaveBeenCalled();
  else expect(mocks.requests).toHaveBeenCalledWith({
    by: ['projectId'], _count: true, where: { projectId: { in: ['p'] }, origin: 'cliente', resolvedAt: null }
  });
  expect(board.props.cards[0].participants).toEqual([owner, collaborator]);
  expect(board.props.trash[0].participants).toEqual([owner, collaborator]);
  const scope = role === 'admin' ? {} : { OR: [{ ownerId: 'viewer' }, { collaborators: { some: { userId: 'viewer' } } }] };
  expect(mocks.findMany.mock.calls.map(([args]) => args.where)).toEqual([
    { ...scope, deletedAt: null }, { ...scope, deletedAt: { not: null } }
  ]);
  for (const [args] of mocks.findMany.mock.calls) {
    expect(args.include).toEqual({ owner: { select: { id: true, email: true, name: true } }, collaborators: { select: { user: { select: { id: true, email: true, name: true } } } } });
  }
});
