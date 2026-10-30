import { z } from 'zod';
export class EngineConstraintError extends Error {
    constructor(message: string) { super(message); this.name = 'EngineConstraintError'; }
}
export type AggregateCoverage = {
    aggregate: string;
    field: string;
    group: Record<string, unknown>;
    rows: number;
    observed: number;
    missing: number;
    nullCount: number;
};
export type Row = Record<string, unknown>;
export const MAX_ROWS = 20000;
export const fieldSchema = z.string().min(1).max(120).regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/).refine(s => !['__proto__', 'prototype', 'constructor'].includes(s), 'Unsafe field');
const scalar = z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]);
export const operationsSchema = z.array(z.discriminatedUnion('op', [
    z.object({ op: z.literal('filter'), field: fieldSchema, operator: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists', 'isNull']), value: z.union([scalar, z.array(scalar).max(1000)]).optional(), rightField: fieldSchema.optional() }).strict().refine(v => (v.value !== undefined) !== Boolean(v.rightField), 'Provide value or rightField exclusively'),
    z.object({ op: z.literal('select'), fields: z.array(fieldSchema).min(1).max(100) }).strict(),
    z.object({ op: z.literal('derive'), as: fieldSchema, field: fieldSchema, fn: z.enum(['trim', 'lower', 'upper', 'add', 'subtract', 'multiply', 'divide', 'year', 'month', 'day']), value: z.number().finite().optional(), valueField: fieldSchema.optional() }).strict().refine(v => !(v.value !== undefined && v.valueField), 'Provide value or valueField exclusively'),
    z.object({ op: z.literal('join'), datasetId: z.string().min(1).max(100), kind: z.enum(['inner', 'left', 'anti']), left: fieldSchema, right: fieldSchema, prefix: fieldSchema.optional() }).strict(),
    z.object({ op: z.literal('union'), datasetId: z.string().min(1).max(100) }).strict(),
    z.object({ op: z.literal('group'), by: z.array(fieldSchema).max(20), aggregates: z.array(z.object({ as: fieldSchema, fn: z.enum(['count', 'countDistinct', 'sum', 'avg', 'min', 'max', 'median']), field: fieldSchema.optional() }).strict()).min(1).max(30) }).strict(),
    z.object({ op: z.literal('sort'), by: z.array(z.object({ field: fieldSchema, direction: z.enum(['asc', 'desc']) }).strict()).min(1).max(10) }).strict(),
    z.object({ op: z.literal('limit'), count: z.number().int().min(0).max(MAX_ROWS) }).strict(),
])).min(1).max(30);
export type Operation = z.infer<typeof operationsSchema>[number];
const own = (r: Row, k: string) => Object.prototype.hasOwnProperty.call(r, k);
function key(v: unknown): string | undefined { return v === null || v === undefined || !['string', 'number', 'boolean'].includes(typeof v) ? undefined : JSON.stringify([typeof v, v]); }
function numeric(v: unknown): number {
    if (typeof v !== 'number' || !Number.isFinite(v))
        throw new EngineConstraintError('Expected finite numeric values; no automatic coercion.');
    return v;
}
function bounded(rows: Row[]) {
    if (rows.length > MAX_ROWS)
        throw new EngineConstraintError('Row limit exceeded; narrow filters or aggregate first.');
    return rows;
}
export function transformRows(input: Row[], operations: Operation[], resolve: (id: string) => {
    rows: Row[];
    complete: boolean;
}, report?: (coverage: AggregateCoverage) => void): Row[] {
    let rows = input.map(r => ({ ...r }));
    for (const op of operations) {
        const requireField = (field: string) => {
            if (rows.length && !rows.some(r => own(r, field)))
                throw new EngineConstraintError('Unknown field; inspect dataset columns before transforming.');
        };
        if (op.op === 'filter' && !['exists', 'isNull'].includes(op.operator))
            requireField(op.field);
        if (op.op === 'derive') {
            requireField(op.field);
            if (op.valueField)
                requireField(op.valueField);
        }
        if (op.op === 'filter' && op.rightField)
            requireField(op.rightField);
        if (op.op === 'select')
            op.fields.forEach(requireField);
        if (op.op === 'sort')
            op.by.forEach(s => requireField(s.field));
        if (op.op === 'group') {
            op.by.forEach(requireField);
            op.aggregates.forEach(a => {
                if (a.field)
                    requireField(a.field);
            });
        }
        if (op.op === 'filter')
            rows = rows.filter(r => {
                if (op.rightField && !own(r, op.rightField))
                    throw new EngineConstraintError('Unknown comparison field; inspect dataset columns.');
                const v = r[op.field], x = op.rightField ? r[op.rightField] : op.value;
                switch (op.operator) {
                    case 'exists': return own(r, op.field) === x;
                    case 'isNull': return own(r, op.field) && (v === null) === x;
                    case 'eq': return own(r, op.field) && v === x;
                    case 'ne': return own(r, op.field) && v !== x;
                    case 'in': return Array.isArray(x) && x.includes(v as never);
                    case 'contains': return typeof v === 'string' && typeof x === 'string' && v.includes(x);
                    default:
                        if (v === null || v === undefined)
                            return false;
                        if (typeof v !== typeof x || !['number', 'string'].includes(typeof v))
                            throw new EngineConstraintError('Comparison requires matching scalar types.');
                        return op.operator === 'gt' ? v! > x! : op.operator === 'gte' ? v! >= x! : op.operator === 'lt' ? v! < x! : v! <= x!;
                }
            });
        else if (op.op === 'select')
            rows = rows.map(r => Object.fromEntries(op.fields.filter(f => own(r, f)).map(f => [f, r[f]])));
        else if (op.op === 'derive')
            rows = rows.map(r => {
                if (!own(r, op.field))
                    return { ...r };
                const v = r[op.field];
                let value: unknown = null;
                if (v !== null) {
                    if (['trim', 'lower', 'upper'].includes(op.fn)) {
                        if (typeof v !== 'string')
                            throw new EngineConstraintError('Normalization requires strings.');
                        value = op.fn === 'trim' ? v.trim() : op.fn === 'lower' ? v.toLowerCase() : v.toUpperCase();
                    }
                    else if (['year', 'month', 'day'].includes(op.fn)) {
                        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(v))
                            throw new EngineConstraintError('Date requires valid ISO date or timestamp with explicit timezone.');
                        const literal = v.slice(0, 10), calendar = new Date(literal + 'T00:00:00Z');
                        if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== literal)
                            throw new EngineConstraintError('Invalid calendar date.');
                        const d = new Date(v);
                        if (!Number.isFinite(d.getTime()))
                            throw new EngineConstraintError('Invalid date.');
                        const parts = v.length === 10 ? { year: Number(v.slice(0, 4)), month: Number(v.slice(5, 7)), day: Number(v.slice(8, 10)) } : Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map(p => [p.type, Number(p.value)]));
                        value = parts[op.fn];
                    }
                    else {
                        if (op.valueField && !own(r, op.valueField))
                            throw new EngineConstraintError('Unknown arithmetic field; inspect dataset columns.');
                        const a = numeric(v), b = numeric(op.valueField ? r[op.valueField] : op.value);
                        value = op.fn === 'add' ? a + b : op.fn === 'subtract' ? a - b : op.fn === 'multiply' ? a * b : a / b;
                        numeric(value);
                    }
                }
                return { ...r, [op.as]: value };
            });
        else if (op.op === 'limit')
            rows = rows.slice(0, op.count);
        else if (op.op === 'sort')
            rows = [...rows].sort((a, b) => {
                for (const s of op.by) {
                    const x = a[s.field], y = b[s.field];
                    if (x === y)
                        continue;
                    if (x == null)
                        return 1;
                    if (y == null)
                        return -1;
                    if (typeof x !== typeof y || !['number', 'string', 'boolean'].includes(typeof x))
                        throw new EngineConstraintError('Sort requires homogeneous scalar fields.');
                    const c = x! < y! ? -1 : 1;
                    return s.direction === 'asc' ? c : -c;
                }
                return 0;
            });
        else if (op.op === 'union')
            rows = bounded([...rows, ...resolve(op.datasetId).rows.map(r => ({ ...r }))]);
        else if (op.op === 'join') {
            const right = resolve(op.datasetId);
            requireField(op.left);
            if (right.rows.length && !right.rows.some(r => own(r, op.right)))
                throw new EngineConstraintError('Unknown right join field; inspect dataset columns.');
            if (op.kind === 'anti' && !right.complete)
                throw new EngineConstraintError('Anti join requires complete right dataset within its stated scope.');
            if (op.kind === 'anti' && right.rows.some(r => key(r[op.right]) === undefined))
                throw new EngineConstraintError('Anti join requires usable non-null right keys for every reference row; unknown keys cannot prove absence.');
            const index = new Map<string, Row[]>();
            for (const r of right.rows) {
                const k = key(r[op.right]);
                if (k !== undefined) {
                    const bucket = index.get(k) || [];
                    bucket.push(r);
                    index.set(k, bucket);
                }
            }
            const out: Row[] = [];
            for (const l of rows) {
                const k = key(l[op.left]);
                const matches = k === undefined ? [] : index.get(k) || [];
                if (op.kind === 'anti') {
                    if (k !== undefined && !matches.length)
                        out.push({ ...l });
                }
                else if (matches.length) {
                    for (const r of matches) {
                        if (Object.keys(r).some(f => own(l, (op.prefix || 'right_') + f)))
                            throw new EngineConstraintError('Join prefix collides with an existing field; choose a different prefix.');
                        out.push({ ...l, ...Object.fromEntries(Object.entries(r).map(([f, v]) => [(op.prefix || 'right_') + f, v])) });
                        bounded(out);
                    }
                }
                else if (op.kind === 'left')
                    out.push({ ...l });
            }
            rows = bounded(out);
        }
        else if (op.op === 'group') {
            const groups = new Map<string, Row[]>();
            if (!op.by.length)
                groups.set('[]', []);
            for (const r of rows) {
                const k = JSON.stringify(op.by.map(f => [own(r, f), r[f]]));
                const bucket = groups.get(k) || [];
                bucket.push(r);
                groups.set(k, bucket);
            }
            rows = [...groups.values()].map(items => {
                const out: Row = {};
                for (const f of op.by)
                    if (items[0] && own(items[0], f))
                        out[f] = items[0][f];
                for (const a of op.aggregates) {
                    if (a.fn === 'count') {
                        out[a.as] = items.length;
                        continue;
                    }
                    if (!a.field)
                        throw new EngineConstraintError('Aggregate requires field.');
                    report?.({ aggregate: a.as, field: a.field, group: Object.fromEntries(op.by.filter(f => items[0] && own(items[0], f)).map(f => [f, items[0][f]])), rows: items.length, observed: items.filter(r => own(r, a.field!) && r[a.field!] !== null).length, missing: items.filter(r => !own(r, a.field!)).length, nullCount: items.filter(r => own(r, a.field!) && r[a.field!] === null).length });
                    const values = items.filter(r => own(r, a.field!) && r[a.field!] !== null).map(r => r[a.field!]);
                    if (a.fn === 'countDistinct') {
                        out[a.as] = new Set(values.map(v => JSON.stringify([typeof v, v]))).size;
                        continue;
                    }
                    const numbers = values.map(numeric).sort((a, b) => a - b);
                    out[a.as] = !numbers.length ? (a.fn === 'sum' ? 0 : null) : a.fn === 'sum' ? numbers.reduce((a, b) => a + b, 0) : a.fn === 'avg' ? numbers.reduce((a, b) => a + b, 0) / numbers.length : a.fn === 'min' ? numbers[0] : a.fn === 'max' ? numbers[numbers.length - 1] : (numbers[Math.floor((numbers.length - 1) / 2)] + numbers[Math.floor(numbers.length / 2)]) / 2;
                    if (out[a.as] !== null)
                        numeric(out[a.as]);
                }
                return out;
            });
        }
        bounded(rows);
    }
    return rows;
}
