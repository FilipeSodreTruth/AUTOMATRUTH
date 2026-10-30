import { describe, expect, it } from 'vitest';
import { filterProjects, getProjectPeople } from '@/lib/project-filters';
const ana = { id: 'a', name: 'Ana', email: 'ana@a.com' };
const other = { id: 'b', name: 'Ana', email: 'ana@b.com' };
const cards = [
  { id: '1', name: 'Ração', description: null, erp: 'bling', participants: [ana, other], archived: true },
  { id: '2', name: 'Loja', description: 'Coleção verão', erp: 'bling', participants: [other] },
  { id: '3', name: 'Ração Olist', description: null, erp: 'olist', participants: [ana] }
];
describe('filtros de projetos', () => {
  it('normaliza caixa, acentos e espaços e aceita descrição nula', () => {
    expect(filterProjects(cards, 'bling', ' RACAO ', '').map(p => p.id)).toEqual(['1']);
    expect(filterProjects(cards, 'bling', 'VERAO', '').map(p => p.id)).toEqual(['2']);
  });
  it('combina pessoa por ID com texto e ERP, incluindo colaboradores e arquivados', () => {
    expect(filterProjects(cards, 'bling', '', 'a').map(p => p.id)).toEqual(['1']);
    expect(filterProjects(cards, 'bling', '', 'b').map(p => p.id)).toEqual(['1', '2']);
    expect(filterProjects(cards, 'bling', 'verao', 'a')).toEqual([]);
    expect(filterProjects(cards, 'olist', 'racao', 'a').map(p => p.id)).toEqual(['3']);
    expect(filterProjects(cards, 'bling', '', '').map(p => p.id)).toEqual(['1', '2']);
  });
  it('deduplica por ID sem confundir homônimos nem alterar cartões', () => {
    expect(getProjectPeople(cards)).toEqual([ana, other]);
    expect(cards[0].participants).toEqual([ana, other]);
  });
});
