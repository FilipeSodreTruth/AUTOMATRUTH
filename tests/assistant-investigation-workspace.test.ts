import { it, expect, vi, beforeEach } from 'vitest';
vi.mock('../lib/assistant/investigation/sources', () => ({ describeSources: vi.fn(async () => ({ resources: [] })), collectRecords: vi.fn() }));
import { collectRecords } from '../lib/assistant/investigation/sources';
import { createInvestigationWorkspace } from '../lib/assistant/investigation/workspace';
const ctx = { projectId: 'p', userId: 'u' };
const data = (rows: Record<string, unknown>[], binding = 'private') => ({ rows, complete: false, scope: 'filtered products', sources: [{ source: 'bling', resource: 'products', checkedAt: 'now', filters: {} }], warnings: ['partial'], binding });
beforeEach(() => vi.mocked(collectRecords).mockReset());
it('isolates ids, immutable transforms, bounded evidence and private bindings', async () => {
    vi.mocked(collectRecords).mockResolvedValue(data([{ id: 0, value: 1 }, { id: 2, value: 3 }]));
    const w = createInvestigationWorkspace(ctx);
    const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' });
    expect(JSON.stringify(d)).not.toContain('private');
    expect(d.verified).toBe(true);
    expect(d.complete).toBe(false);
    const t: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'limit', count: 1 }] });
    expect(t.rowCount).toBe(1);
    expect((await w.call('workspace_inspect', { datasetId: d.datasetId }) as any).rowCount).toBe(2);
    const other = createInvestigationWorkspace(ctx);
    await expect(other.call('workspace_inspect', { datasetId: d.datasetId })).rejects.toThrow();
    w.close();
    await expect(w.call('workspace_inspect', { datasetId: t.datasetId })).rejects.toThrow();
});
it('pins connections and refuses mixed accounts', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValueOnce(data([{ id: 1 }], 'a')).mockResolvedValueOnce(data([{ id: 2 }], 'b')); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); await expect(w.call('workspace_load', { source: 'bling', resource: 'products' })).rejects.toThrow(); await expect(w.call('workspace_inspect', { datasetId: d.datasetId })).rejects.toThrow(); });
it('enriches server-resolved IDs preserving zero and bounds serialized sample', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValueOnce(data([{ id: 0 }, { id: 2 }])).mockResolvedValueOnce(data([{ id: 0, text: 'a'.repeat(40000) }])); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); const out = await w.call('workspace_enrich', { resource: 'products', datasetId: d.datasetId, idField: 'id' }); expect(vi.mocked(collectRecords).mock.calls[1][1].ids).toEqual(['0', '2']); expect(JSON.stringify(out).length).toBeLessThanOrEqual(16000); });
it('bounds memory across immutable tables and rejects unrecognized grammar', async () => {
    const w = createInvestigationWorkspace(ctx);
    vi.mocked(collectRecords).mockResolvedValue(data(Array.from({ length: 5000 }, (_, id) => ({ id }))));
    let d: any;
    for (let i = 0; i < 4; i++)
        d = await w.call('workspace_load', { source: 'bling', resource: 'products' });
    await expect(w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'limit', count: 1 }] })).rejects.toThrow('memory');
    await expect(w.call('workspace_load', { source: 'bling', resource: 'products', url: 'http://localhost' })).rejects.toThrow();
});
it('reports missing fields and null independently while retaining exact restricted scopes', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue({ ...data([{ n: 0 }, { n: null }, {}]), complete: true }); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); expect(d.scope).toBe('filtered products'); expect(d.columns[0]).toMatchObject({ name: 'n', types: ['number', 'null'], missingCount: 1, nullCount: 1 }); expect((await w.call('workspace_describe', {}) as any).verified).toBe(false); });
it('invalidates previously loaded data when collector detects ACCOUNT_CHANGED', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValueOnce(data([{ id: 1 }])); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); vi.mocked(collectRecords).mockRejectedValueOnce(Object.assign(new Error('changed'), { code: 'ACCOUNT_CHANGED' })); await expect(w.call('workspace_load', { source: 'bling', resource: 'products' })).rejects.toThrow(); await expect(w.call('workspace_inspect', { datasetId: d.datasetId })).rejects.toThrow(); });
it('retains explicit derivation scope and subset restrictions', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue({ ...data([{ id: 1 }, { id: 2 }]), complete: true }); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); const t: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'filter', field: 'id', operator: 'eq', value: 1 }, { op: 'limit', count: 1 }] }); expect(t.scope).toContain('filter'); expect(t.restrictions).toEqual(expect.arrayContaining([expect.objectContaining({ op: 'filter' })])); });
it('reports numerical aggregate observed, missing and null coverage', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue({ ...data([{ n: 4 }, { n: null }, {}]), complete: true }); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); const t: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'group', by: [], aggregates: [{ as: 'sum', fn: 'sum', field: 'n' }] }] }); expect(t.aggregateCoverage[0]).toMatchObject({ aggregate: 'sum', field: 'n', rows: 3, observed: 1, missing: 1, nullCount: 1 }); expect(t.warnings.join(' ')).toContain('observed'); });
it('does not use deliberately limited reference data to prove absence', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue({ ...data([{ id: 1 }, { id: 2 }]), complete: true }); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); const limited: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'limit', count: 1 }] }); expect(limited.complete).toBe(false); await expect(w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'join', datasetId: limited.datasetId, kind: 'anti', left: 'id', right: 'id' }] })).rejects.toThrow('complete'); });
it('bounds lineage across repeated empty self unions', async () => {
    const w = createInvestigationWorkspace(ctx);
    vi.mocked(collectRecords).mockResolvedValue({ ...data([]), complete: true });
    let d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' });
    for (let i = 0; i < 20; i++) {
        d = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'union', datasetId: d.datasetId }] });
        expect(d.restrictions.length).toBeLessThanOrEqual(100);
        expect(JSON.stringify(d).length).toBeLessThanOrEqual(16000);
    }
    expect(d.lineageTruncated).toBe(true);
});
it('caps workspace bytes independently of row count', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue(data([{ text: 'x'.repeat(11 * 1024 * 1024) }])); await expect(w.call('workspace_load', { source: 'bling', resource: 'products' })).rejects.toThrow('byte'); });
it('returns actionable safe enum issues and preserves non-null zero after correction', async () => {
    const w = createInvestigationWorkspace(ctx);
    vi.mocked(collectRecords).mockResolvedValue(data([{ n: 0 }, { n: null }, {}]));
    const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' });
    try {
        await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'filter', field: 'n', operator: 'SECRET_INVALID_VALUE', value: false }] });
        throw Error('expected rejection');
    }
    catch (e: any) {
        expect(e.hint).toContain('operations.0.operator');
        expect(e.hint).toContain('isNull');
        expect(e.hint).not.toContain('SECRET_INVALID_VALUE');
    }
    const t: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'filter', field: 'n', operator: 'isNull', value: false }] });
    expect(t.sample).toEqual([{ n: 0 }]);
});
it('provides trusted constraint reasons while hiding unexpected backend messages', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue(data([{ n: 'x' }])); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); await expect(w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'group', by: [], aggregates: [{ as: 'total', fn: 'sum', field: 'n' }] }] })).rejects.toMatchObject({ hint: expect.stringContaining('finite numeric') }); vi.mocked(collectRecords).mockRejectedValueOnce(Error('SECRET_BACKEND')); await expect(w.call('workspace_load', { source: 'bling', resource: 'products' })).rejects.toMatchObject({ message: 'Workspace operation failed.', hint: expect.not.stringContaining('SECRET_BACKEND') }); });
it('clips displayed strings while analysis retains full values', async () => { const w = createInvestigationWorkspace(ctx); const text = 'x'.repeat(500); vi.mocked(collectRecords).mockResolvedValue(data([{ text }])); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); expect(d.sample[0].text.length).toBe(200); expect(d.sampleValueTruncated).toBe(true); const t: any = await w.call('workspace_transform', { datasetId: d.datasetId, operations: [{ op: 'filter', field: 'text', operator: 'eq', value: text }] }); expect(t.rowCount).toBe(1); });
it('load schema has no dataset prerequisites and rejects detail options', async () => { const w = createInvestigationWorkspace(ctx); const schema: any = w.tools.find(t => t.name === 'workspace_load')!.inputSchema; expect(Object.keys(schema.properties)).toEqual(['source', 'resource', 'filters', 'fields', 'limit']); await expect(w.call('workspace_load', { source: 'bling', resource: 'products', mode: 'list', idsFrom: { datasetId: 'x', field: 'id' } })).rejects.toThrow(); await expect(w.call('workspace_enrich', { datasetId: 'x', idField: 'id', resource: 'products' })).rejects.toMatchObject({ hint: expect.stringContaining('workspace_load') }); });
it('unknown dataset hint lists only valid current-session IDs', async () => { const w = createInvestigationWorkspace(ctx); vi.mocked(collectRecords).mockResolvedValue(data([{ id: 1 }])); const d: any = await w.call('workspace_load', { source: 'bling', resource: 'products' }); await expect(w.call('workspace_enrich', { datasetId: 'invented', idField: 'id', resource: 'products' })).rejects.toMatchObject({ hint: expect.stringContaining(d.datasetId) }); });
it('distinguishes complete source coverage from a partial display and follows explicit next-page arguments', async () => {
 const w=createInvestigationWorkspace(ctx);
 vi.mocked(collectRecords).mockResolvedValue({...data(Array.from({length:12},(_,i)=>({sku:String(i).padStart(3,'0'),price:53.69}))),complete:true});
 const first:any=await w.call('workspace_load',{source:'bling',resource:'products'});
 expect(first).toMatchObject({rowCount:12,complete:true,returned:5,sampleTruncated:true,hasMore:true,nextOffset:5});
 expect(first.nextPage).toEqual({datasetId:first.datasetId,offset:5,limit:100});
 const last:any=await w.call('workspace_inspect',first.nextPage);
 expect(last).toMatchObject({rowCount:12,returned:7,offset:5,hasMore:false,nextOffset:null,nextPage:null});
 expect([...first.sample,...last.sample].map(r=>r.sku)).toEqual(['000','001','002','003','004','005','006','007','008','009','010','011']);
});
it('exposes filled counts independently of zero, empty strings, missing and null',async()=>{
 const w=createInvestigationWorkspace(ctx);vi.mocked(collectRecords).mockResolvedValue(data([{price:0},{price:10},{price:null},{price:''},{}]));
 const d:any=await w.call('workspace_load',{source:'local',resource:'products'});
 expect(d.columns.find((c:any)=>c.name==='price')).toMatchObject({missingCount:1,nullCount:1,nonNullCount:3,zeroCount:1,emptyStringCount:1});
});
it('explains valid operation discriminators after an invented operation without echoing the invalid value',async()=>{
 const w=createInvestigationWorkspace(ctx);vi.mocked(collectRecords).mockResolvedValue(data([{total:1}]));const d:any=await w.call('workspace_load',{source:'bling',resource:'sales_orders'});
 await expect(w.call('workspace_transform',{datasetId:d.datasetId,operations:[{op:'SECRET_BAD_OP',by:[]}]})).rejects.toMatchObject({hint:expect.stringMatching(/operations\.0\.op.*group/)});
});
