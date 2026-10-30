import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssistantContext } from '../access';
import { collectRecords, describeSources, type DatasetData } from './sources';
import { fieldSchema, MAX_ROWS, operationsSchema, transformRows, type Row, type Operation, type AggregateCoverage } from './engine';
type WorkspaceDataset = DatasetData & {
    restrictions?: Operation[];
    aggregateCoverage?: AggregateCoverage[];
};
const id = z.string().min(1).max(100);
const loadSchema = z.object({ source: z.enum(['local', 'bling']), resource: z.string().min(1).max(100), filters: z.record(z.string(), z.unknown()).optional(), fields: z.array(fieldSchema).max(100).optional(), mode: z.enum(['list', 'details']).optional(), ids: z.array(z.string()).max(100).optional(), limit: z.number().int().min(1).max(5000).optional(), idsFrom: z.object({ datasetId: id, field: fieldSchema }).strict().optional() }).strict();
const transformSchema = z.object({ datasetId: id, operations: operationsSchema }).strict();
const inspectSchema = z.object({ datasetId: id, offset: z.number().int().min(0).max(MAX_ROWS).optional(), limit: z.number().int().min(0).max(100).optional(), fields: z.array(fieldSchema).max(100).optional() }).strict();
const schemas = { workspace_describe: z.object({}).strict(), workspace_load: loadSchema, workspace_transform: transformSchema, workspace_inspect: inspectSchema };
export class WorkspaceError extends Error {
    constructor(readonly code: string, message: string, readonly hint: string) { super(message); this.name = 'WorkspaceError'; }
}
const descriptions = { workspace_describe: 'Discover readable resources, filters and explicit list/detail fields. Capability metadata only.', workspace_load: 'Collect project-scoped records into ephemeral dataset. idsFrom resolves dataset field IDs on server.', workspace_transform: 'Apply strict declarative operations, producing new immutable dataset. Numeric aggregation never coerces strings. Anti join requires complete right dataset and excludes unknown keys.', workspace_inspect: 'Inspect field types and bounded sample/page with real completeness and scope. Missing fields are distinct from null.' };
export function createInvestigationWorkspace(context: AssistantContext, options: {
    signal?: AbortSignal;
} = {}) {
    const datasets = new Map<string, WorkspaceDataset>();
    let closed = false;
    let binding: string | undefined;
    let connectionInvalid = false;
    function active(signal?: AbortSignal) {
        if (closed)
            throw new Error('Workspace closed.');
        options.signal?.throwIfAborted();
        signal?.throwIfAborted();
    }
    function get(datasetId: string) {
        const d = datasets.get(datasetId);
        if (!d)
            throw new Error('Unknown dataset ID in this workspace; load records again.');
        return d;
    }
    function store(d: WorkspaceDataset) {
        const count = [...datasets.values()].reduce((a, x) => a + x.rows.length, 0);
        if (count + d.rows.length > MAX_ROWS)
            throw new Error('Workspace memory limit exceeded (20000 rows). Narrow collection filters.');
        const datasetId = randomUUID();
        datasets.set(datasetId, d);
        return datasetId;
    }
    function metadata(datasetId: string, offset = 0, limit = 5, fields?: string[]) {
        const d = get(datasetId);
        const columnMap = new Map<string, {
            types: Set<string>;
            present: number;
            nullCount: number;
        }>();
        for (const row of d.rows)
            for (const [name, value] of Object.entries(row)) {
                if (!fieldSchema.safeParse(name).success)
                    continue;
                const c = columnMap.get(name) || { types: new Set<string>(), present: 0, nullCount: 0 };
                c.present++;
                if (value === null)
                    c.nullCount++;
                c.types.add(value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
                columnMap.set(name, c);
            }
        const columns = [...columnMap].slice(0, 100).map(([name, c]) => ({ name, types: [...c.types], missingCount: d.rows.length - c.present, nullCount: c.nullCount }));
        const result = { verified: true, datasetId, rowCount: d.rows.length, complete: d.complete, scope: d.scope, restrictions: d.restrictions || [], aggregateCoverage: (d.aggregateCoverage || []).slice(0, 50), aggregateCoverageSummary: { entries: (d.aggregateCoverage || []).length, observed: (d.aggregateCoverage || []).reduce((n, c) => n + c.observed, 0), missing: (d.aggregateCoverage || []).reduce((n, c) => n + c.missing, 0), nullCount: (d.aggregateCoverage || []).reduce((n, c) => n + c.nullCount, 0) }, aggregateCoverageTruncated: (d.aggregateCoverage || []).length > 50, sources: d.sources, warnings: [...d.warnings], columns, sample: [] as Row[], offset, returned: 0, sampleTruncated: false };
        for (const r of d.rows.slice(offset, offset + limit)) {
            const sample = Object.fromEntries(Object.entries(r).filter(([k]) => fieldSchema.safeParse(k).success && (!fields || fields.includes(k))));
            result.sample.push(sample);
            if (JSON.stringify(result).length > 15000) {
                result.sample.pop();
                result.sampleTruncated = true;
                break;
            }
        }
        result.returned = result.sample.length;
        // Metadata itself is bounded without cutting serialized JSON.
        while (JSON.stringify(result).length > 16000 && result.columns.length)
            result.columns.pop();
        if (JSON.stringify(result).length > 16000) {
            result.sources = [];
            result.restrictions = [];
            result.aggregateCoverage = [];
            result.aggregateCoverageTruncated = true;
            result.warnings = ['Metadata exceeded output limit; narrow collection filters. Aggregate coverage summary counts remain available; totals describe observed non-null values.'];
            result.scope = d.scope.slice(0, 1000);
        }
        return result;
    }
    return { tools: Object.entries(schemas).map(([name, schema]) => ({ name, description: descriptions[name as keyof typeof descriptions], inputSchema: z.toJSONSchema(schema) })),
        async call(name: string, args: unknown, callOptions: {
            signal?: AbortSignal;
        } = {}) {
            try {
                active(callOptions.signal);
                if (!Object.prototype.hasOwnProperty.call(schemas, name))
                    throw new Error('Unknown workspace tool.');
                const signal = options.signal && callOptions.signal ? AbortSignal.any([options.signal, callOptions.signal]) : options.signal || callOptions.signal;
                if (name === 'workspace_describe') {
                    schemas.workspace_describe.parse(args);
                    return { verified: false, capabilities: await describeSources(context, { signal }) };
                }
                if (name === 'workspace_load') {
                    if (connectionInvalid)
                        throw new Error('Connection changed; start a new investigation.');
                    const parsed = loadSchema.parse(args);
                    const { idsFrom, ...input } = parsed;
                    if (idsFrom) {
                        if (input.ids)
                            throw new Error('Use ids or idsFrom, not both.');
                        const values = get(idsFrom.datasetId).rows.map(r => r[idsFrom.field]).filter(v => v !== null && v !== undefined);
                        if (values.some(v => !['string', 'number'].includes(typeof v)))
                            throw new Error('IDs must be strings or numbers.');
                        input.ids = [...new Set(values.map(String))];
                        if (input.ids.length > 100)
                            throw new Error('Details limited to 100 IDs.');
                        if (!input.ids.length)
                            throw new Error('idsFrom contains no IDs.');
                    }
                    const d = await collectRecords(context, input, { signal });
                    active(signal);
                    if (d.binding) {
                        if (binding && binding !== d.binding) {
                            datasets.clear();
                            connectionInvalid = true;
                            throw new Error('Connection changed; datasets invalidated. Start new investigation.');
                        }
                        binding = d.binding;
                    }
                    const copy = { ...d, rows: structuredClone(d.rows) };
                    return metadata(store(copy));
                }
                if (name === 'workspace_transform') {
                    const parsed = transformSchema.parse(args);
                    const base = get(parsed.datasetId);
                    const referenced: WorkspaceDataset[] = [];
                    const coverage: AggregateCoverage[] = [];
                    const rows = transformRows(base.rows, parsed.operations, datasetId => { const d = get(datasetId); referenced.push(d); return d; }, c => coverage.push(c));
                    const all = [base, ...referenced];
                    const restrictions = [...all.flatMap(d => d.restrictions || []), ...parsed.operations];
                    const combined: WorkspaceDataset = { rows, restrictions, aggregateCoverage: [...all.flatMap(d => d.aggregateCoverage || []), ...coverage], complete: all.every(d => d.complete) && !parsed.operations.some(op=>op.op==='limit'), scope: [...new Set(all.map(d => d.scope))].join(' + ') + '; derived operations: ' + JSON.stringify(parsed.operations), sources: all.flatMap(d => d.sources).filter((s, i, a) => a.findIndex(v => JSON.stringify(v) === JSON.stringify(s)) === i), warnings: [...new Set([...all.flatMap(d => d.warnings), ...(parsed.operations.some(op=>op.op==='limit')?['Explicit limit restricts reference coverage; this dataset cannot prove absence via anti join.']:[]), ...(coverage.some(c => c.missing || c.nullCount) ? ['Aggregates describe observed non-null values only; inspect aggregateCoverage for missing and null counts.'] : []), 'Derived result only describes the explicit source scopes and operations; scoped anti joins do not prove global absence.'])], binding };
                    return metadata(store(combined));
                }
                const parsed = inspectSchema.parse(args);
                return metadata(parsed.datasetId, parsed.offset, parsed.limit, parsed.fields);
            }
            catch (error) {
                if (error && typeof error === 'object' && 'code' in error && error.code === 'ACCOUNT_CHANGED') {
                    datasets.clear();
                    binding = undefined;
                    connectionInvalid = true;
                }
                if (error instanceof z.ZodError)
                    throw new WorkspaceError('INVALID_ARGUMENT', 'Invalid workspace arguments.', 'Use the published strict tool schema; inspect columns and choose supported operations.');
                if (error instanceof Error && ('code' in error || error.name === 'AbortError' || error.name === 'TimeoutError'))
                    throw error;
                throw new WorkspaceError('WORKSPACE_CONSTRAINT', error instanceof Error ? error.message : 'Workspace operation failed.', 'Inspect the dataset columns and completeness; narrow filters, correct field types or reload records in a new investigation.');
            }
        }, close() { datasets.clear(); binding = undefined; closed = true; } };
}
