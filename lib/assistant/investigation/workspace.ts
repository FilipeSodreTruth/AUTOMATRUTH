import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssistantContext } from '../access';
import { collectRecords, describeSources, type DatasetData } from './sources';
import { EngineConstraintError, fieldSchema, MAX_ROWS, operationsSchema, transformRows, type Row, type Operation, type AggregateCoverage } from './engine';
type WorkspaceDataset = DatasetData & {
    restrictions?: Operation[];
    aggregateCoverage?: AggregateCoverage[];
    lineageTruncated?: boolean;
};
const id = z.string().min(1).max(100);
const loadSchema = z.object({ source: z.enum(['local', 'bling']), resource: z.string().min(1).max(100), filters: z.record(z.string(), z.unknown()).optional(), fields: z.array(fieldSchema).max(100).optional(), limit: z.number().int().min(1).max(5000).optional() }).strict();
const enrichSchema = z.object({ datasetId: id, idField: fieldSchema, resource: z.string().min(1).max(100), fields: z.array(fieldSchema).max(100).optional() }).strict();
const transformSchema = z.object({ datasetId: id, operations: operationsSchema }).strict();
const inspectSchema = z.object({ datasetId: id, offset: z.number().int().min(0).max(MAX_ROWS).optional(), limit: z.number().int().min(0).max(100).optional(), fields: z.array(fieldSchema).max(100).optional() }).strict();
const schemas = { workspace_describe: z.object({}).strict(), workspace_load: loadSchema, workspace_enrich: enrichSchema, workspace_transform: transformSchema, workspace_inspect: inspectSchema };
export class WorkspaceError extends Error {
    constructor(readonly code: string, message: string, readonly hint: string) { super(message); this.name = 'WorkspaceError'; }
}
const descriptions = { workspace_describe: 'Discover readable resources, filters and explicit list/detail fields. Capability metadata only.', workspace_load: 'Inicia uma nova tabela listando registros da fonte e recurso. Não precisa de dataset anterior. Informe apenas source, resource e filtros/campos/limite opcionais.', workspace_enrich: 'Carrega detalhes Bling dos IDs de uma tabela já existente. Exige datasetId real desta sessão e idField presente. Até 100 IDs; retorna nova tabela de detalhes para cruzar por join.', workspace_transform: 'Apply strict declarative operations, producing new immutable dataset. Numeric aggregation never coerces strings. Anti join requires complete right dataset and excludes unknown keys.', workspace_inspect: 'Inspect field types and a page of stored rows. Default limit is 5; follow nextPage when hasMore=true, or request limit up to 100. complete describes source coverage, not whether all stored rows are displayed. Missing fields are distinct from null.' };
export function createInvestigationWorkspace(context: AssistantContext, options: {
    signal?: AbortSignal;
} = {}) {
    const datasets = new Map<string, WorkspaceDataset>();
    let closed = false;
    let binding: string | undefined;
    let connectionInvalid = false;
    let storedBytes = 0;
    function compact<T>(items: T[]): T[] {
        const seen = new Set<string>();
        const result: T[] = [];
        for (const item of items) {
            const key = JSON.stringify(item);
            if (!seen.has(key)) {
                seen.add(key);
                result.push(item);
                if (result.length === 100)
                    break;
            }
        }
        return result;
    }
    function active(signal?: AbortSignal) {
        if (closed)
            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Workspace closed.', 'Workspace closed.');
        options.signal?.throwIfAborted();
        signal?.throwIfAborted();
    }
    function get(datasetId: string) {
        const d = datasets.get(datasetId);
        if (!d)
            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Dataset desconhecido nesta sessão.', 'Use workspace_load para iniciar uma tabela. IDs válidos desta sessão: ' + ([...datasets.keys()].slice(-20).join(', ') || 'nenhum') + '. Nunca invente datasetId.');
        return d;
    }
    function store(d: WorkspaceDataset) {
        const count = [...datasets.values()].reduce((a, x) => a + x.rows.length, 0);
        if (count + d.rows.length > MAX_ROWS)
            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Workspace memory limit exceeded (20000 rows). Narrow collection filters.', 'Workspace memory limit exceeded (20000 rows). Narrow collection filters.');
        const bytes = JSON.stringify(d).length * 2;
        if (storedBytes + bytes > 20 * 1024 * 1024)
            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Workspace byte limit exceeded (20 MB); narrow fields or filters.', 'Workspace byte limit exceeded (20 MB); narrow fields or filters.');
        storedBytes += bytes;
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
            zeroCount: number;
            emptyStringCount: number;
        }>();
        for (const row of d.rows)
            for (const [name, value] of Object.entries(row)) {
                if (!fieldSchema.safeParse(name).success)
                    continue;
                const c = columnMap.get(name) || { types: new Set<string>(), present: 0, nullCount: 0, zeroCount: 0, emptyStringCount: 0 };
                c.present++;
                if (value === 0) c.zeroCount++;
                if (value === "") c.emptyStringCount++;
                if (value === null)
                    c.nullCount++;
                c.types.add(value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
                columnMap.set(name, c);
            }
        const columns = [...columnMap].slice(0, 100).map(([name, c]) => ({ name, types: [...c.types], missingCount: d.rows.length - c.present, nullCount: c.nullCount, nonNullCount: c.present - c.nullCount, zeroCount: c.zeroCount, emptyStringCount: c.emptyStringCount }));
        const result = { verified: true, datasetId, rowCount: d.rows.length, complete: d.complete, scope: d.scope, lineageTruncated: d.lineageTruncated || false, restrictions: d.restrictions || [], aggregateCoverage: (d.aggregateCoverage || []).slice(0, 50), aggregateCoverageSummary: { coversAllGroups: !d.lineageTruncated, retainedEntries: (d.aggregateCoverage || []).length, observed: (d.aggregateCoverage || []).reduce((n, c) => n + c.observed, 0), missing: (d.aggregateCoverage || []).reduce((n, c) => n + c.missing, 0), nullCount: (d.aggregateCoverage || []).reduce((n, c) => n + c.nullCount, 0) }, aggregateCoverageTruncated: (d.aggregateCoverage || []).length > 50, sources: d.sources, warnings: [...d.warnings], columns, sample: [] as Row[], offset, returned: 0, sampleTruncated: false, sampleValueTruncated: false, hasMore: false, nextOffset: null as number | null, nextPage: null as {datasetId:string;offset:number;limit:number;fields?:string[]} | null };
        for (const r of d.rows.slice(offset, offset + limit)) {
            const sample = Object.fromEntries(Object.entries(r).filter(([k]) => fieldSchema.safeParse(k).success && (!fields || fields.includes(k))));
            const display = (value: unknown, depth = 0): unknown => {
                if (typeof value === 'string' && value.length > 200) {
                    result.sampleValueTruncated = true;
                    return value.slice(0, 200);
                }
                if (depth >= 3 && value !== null && typeof value === 'object') {
                    result.sampleValueTruncated = true;
                    return '[Nested value omitted from sample]';
                }
                if (Array.isArray(value)) {
                    if (value.length > 10)
                        result.sampleValueTruncated = true;
                    return value.slice(0, 10).map(v => display(v, depth + 1));
                }
                if (value !== null && typeof value === 'object') {
                    if (Object.keys(value).length > 20)
                        result.sampleValueTruncated = true;
                    return Object.fromEntries(Object.entries(value).slice(0, 20).map(([k, v]) => [k, display(v, depth + 1)]));
                }
                return value;
            };
            result.sample.push(display(sample) as Row);
            if (JSON.stringify(result).length > 15000) {
                result.sample.pop();
                result.sampleTruncated = true;
                break;
            }
        }
        result.returned = result.sample.length;
        result.hasMore = offset + result.returned < d.rows.length;
        result.sampleTruncated ||= result.hasMore;
        if (result.hasMore && result.returned > 0) {
            result.nextOffset = offset + result.returned;
            result.nextPage = { datasetId, offset: result.nextOffset, limit: 100, ...(fields ? { fields } : {}) };
        }
        if (result.hasMore && result.returned === 0) result.warnings.push('No row fits this display; select fewer fields and use a positive limit before paginating.');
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
                    throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Unknown workspace tool.', 'Unknown workspace tool.');
                const signal = options.signal && callOptions.signal ? AbortSignal.any([options.signal, callOptions.signal]) : options.signal || callOptions.signal;
                if (name === 'workspace_describe') {
                    schemas.workspace_describe.parse(args);
                    return { verified: false, capabilities: await describeSources(context, { signal }) };
                }
                if (name === 'workspace_load' || name === 'workspace_enrich') {
                    if (connectionInvalid)
                        throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Connection changed; start a new investigation.', 'Connection changed; start a new investigation.');
                    let parent: WorkspaceDataset | undefined;
                    let input: import('./sources').CollectInput;
                    if (name === 'workspace_enrich') {
                        const parsed = enrichSchema.parse(args);
                        parent = get(parsed.datasetId);
                        const values = parent.rows.map(r => Object.prototype.hasOwnProperty.call(r, parsed.idField) ? r[parsed.idField] : undefined).filter(v => v !== null && v !== undefined);
                        if (values.some(v => !['string', 'number'].includes(typeof v)))
                            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'IDs devem ser strings ou números.', 'Escolha idField escalar nas colunas da tabela existente.');
                        const ids = [...new Set(values.map(String))];
                        if (ids.length > 100)
                            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Detalhes limitados a 100 IDs.', 'Filtre ou limite a tabela existente antes de workspace_enrich.');
                        if (!ids.length)
                            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'A tabela não contém IDs utilizáveis.', 'Inspecione idField ou carregue uma tabela com workspace_load.');
                        input = { source: 'bling', resource: parsed.resource, mode: 'details', ids, fields: parsed.fields };
                    }
                    else
                        input = { ...loadSchema.parse(args), mode: 'list' };
                    const d = await collectRecords(context, input, { signal });
                    active(signal);
                    if (d.binding) {
                        if (binding && binding !== d.binding) {
                            datasets.clear();
                            storedBytes = 0;
                            connectionInvalid = true;
                            throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Connection changed; datasets invalidated. Start new investigation.', 'Connection changed; datasets invalidated. Start new investigation.');
                        }
                        binding = d.binding;
                    }
                    const copy: WorkspaceDataset = { ...d, rows: structuredClone(d.rows) };
                    if (parent) {
                        copy.complete = d.complete && parent.complete;
                        copy.scope = (d.scope + '; IDs da tabela no escopo: ' + parent.scope).slice(0, 4000);
                        copy.sources = compact([...parent.sources, ...d.sources]);
                        copy.warnings = compact([...parent.warnings, ...d.warnings]);
                        copy.restrictions = parent.restrictions;
                        copy.lineageTruncated = parent.lineageTruncated;
                    }
                    return metadata(store(copy));
                }
                if (name === 'workspace_transform') {
                    const parsed = transformSchema.parse(args);
                    const base = get(parsed.datasetId);
                    const referenced: WorkspaceDataset[] = [];
                    const coverage: AggregateCoverage[] = [];
                    let coverageTruncated = false;
                    let coverageHasUnknown = false;
                    const rows = transformRows(base.rows, parsed.operations, datasetId => { const d = get(datasetId); referenced.push(d); return d; }, c => {
                        coverageHasUnknown ||= Boolean(c.missing || c.nullCount);
                        if (coverage.length < 100)
                            coverage.push(c);
                        else
                            coverageTruncated = true;
                    });
                    const all = [base, ...referenced];
                    const ancestorOps = [...all.flatMap(d => d.restrictions || []), ...parsed.operations];
                    const restrictions = compact(ancestorOps);
                    const inheritedCoverage = [...all.flatMap(d => d.aggregateCoverage || []), ...coverage];
                    const aggregateCoverage = compact(inheritedCoverage);
                    const fullScope = [...new Set(all.map(d => d.scope))].join(' + ') + '; derived operations: ' + JSON.stringify(parsed.operations);
                    const lineageTruncated = coverageTruncated || all.some(d => d.lineageTruncated) || restrictions.length < ancestorOps.length || aggregateCoverage.length < inheritedCoverage.length || fullScope.length > 4000;
                    const combined: WorkspaceDataset = { rows, restrictions, aggregateCoverage, lineageTruncated, complete: all.every(d => d.complete) && !parsed.operations.some(op => op.op === 'limit'), scope: fullScope.slice(0, 4000), sources: compact(all.flatMap(d => d.sources)), warnings: [...new Set([...all.flatMap(d => d.warnings), ...(parsed.operations.some(op => op.op === 'limit') ? ['Explicit limit restricts reference coverage; this dataset cannot prove absence via anti join.'] : []), ...(coverageHasUnknown ? ['Aggregates describe observed non-null values only; inspect aggregateCoverage for missing and null counts.'] : []), 'Derived result only describes the explicit source scopes and operations; scoped anti joins do not prove global absence.'])], binding };
                    combined.warnings = compact(combined.warnings.map(w => w.slice(0, 1000)));
                    if (lineageTruncated)
                        combined.warnings.push('Lineage metadata compacted or truncated; only retained source scopes and restrictions are shown.');
                    return metadata(store(combined));
                }
                const parsed = inspectSchema.parse(args);
                return metadata(parsed.datasetId, parsed.offset, parsed.limit, parsed.fields);
            }
            catch (error) {
                if (error && typeof error === 'object' && 'code' in error && error.code === 'ACCOUNT_CHANGED') {
                    datasets.clear();
                    storedBytes = 0;
                    binding = undefined;
                    connectionInvalid = true;
                }
                if (error instanceof z.ZodError) {
                    const issues = error.issues.slice(0, 6).map(issue => { const path = issue.path.map(p => String(p).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 80)).join('.'); const detail = issue.code === 'invalid_union' && issue.path.at(-1) === 'op' ? ' allowed=' + JSON.stringify(['filter','select','derive','join','union','group','sort','limit']) : issue.code === 'invalid_value' ? ' allowed=' + JSON.stringify(issue.values) : issue.code === 'invalid_type' ? ' expected=' + issue.expected : issue.code === 'custom' ? ' ' + issue.message : issue.code; return path + ': ' + detail; }).join('; ');
                    throw new WorkspaceError('INVALID_ARGUMENT', 'Invalid workspace arguments.', issues.slice(0, 2000) + '; correct these schema fields without changing the intended analysis.');
                }
                if (error instanceof EngineConstraintError)
                    throw new WorkspaceError('WORKSPACE_CONSTRAINT', error.message, error.message);
                if (error instanceof Error && ('code' in error || error.name === 'AbortError' || error.name === 'TimeoutError'))
                    throw error;
                throw new WorkspaceError('WORKSPACE_CONSTRAINT', 'Workspace operation failed.', 'Inspect the dataset columns and completeness; narrow filters, correct field types or reload records in a new investigation.');
            }
        }, close() { datasets.clear(); storedBytes = 0; binding = undefined; closed = true; } };
}
