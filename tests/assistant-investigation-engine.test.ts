import { describe, it, expect } from 'vitest';
import { transformRows, operationsSchema } from '../lib/assistant/investigation/engine';
describe('declarative investigation algebra', () => {
    it('combines arbitrary projections, normalization, filtering, grouping and sorting without losing zero', () => {
        const rows = [{ name: ' A ', n: 0, g: 'x' }, { name: 'B', n: 8, g: 'x' }, { name: 'C', n: 4, g: 'y' }];
        const result = transformRows(rows, operationsSchema.parse([{ op: 'derive', as: 'label', field: 'name', fn: 'trim' }, { op: 'filter', field: 'n', operator: 'gte', value: 0 }, { op: 'group', by: ['g'], aggregates: [{ as: 'median', fn: 'median', field: 'n' }, { as: 'sum', fn: 'sum', field: 'n' }] }, { op: 'sort', by: [{ field: 'sum', direction: 'desc' }] }]), () => { throw Error(); });
        expect(result).toEqual([{ g: 'x', median: 4, sum: 8 }, { g: 'y', median: 4, sum: 4 }]);
        expect(rows[0]).not.toHaveProperty('label');
    });
    it('distinguishes null and missing, refuses prototype and executable grammar', () => {
        expect(transformRows([{ a: null }, {}], operationsSchema.parse([{ op: 'filter', field: 'a', operator: 'exists', value: true }]), () => { throw Error(); })).toEqual([{ a: null }]);
        for (const value of [[{ op: 'select', fields: ['__proto__'] }], [{ op: 'derive', as: 'x', field: 'a', fn: 'eval' }], [{ op: 'filter', field: 'a', operator: 'regex', value: '.*' }]])
            expect(operationsSchema.safeParse(value).success).toBe(false);
    });
    it('refuses coercion and partial anti joins and excludes null keys', () => {
        expect(() => transformRows([{ n: '2' }], operationsSchema.parse([{ op: 'group', by: [], aggregates: [{ as: 'sum', fn: 'sum', field: 'n' }] }]), () => { throw Error(); })).toThrow();
        const ops = operationsSchema.parse([{ op: 'join', datasetId: 'other', kind: 'anti', left: 'id', right: 'id' }]);
        expect(() => transformRows([{ id: 1 }], ops, () => ({ rows: [], complete: false }))).toThrow();
        expect(transformRows([{ id: null }, {}, { id: 1 }, { id: 2 }], ops, () => ({ rows: [{ id: 1 }], complete: true }))).toEqual([{ id: 2 }]);
    });
    it('unions and joins typed keys, with bounded expansion', () => {
        expect(transformRows([{ id: 0 }, { id: '0' }], operationsSchema.parse([{ op: 'join', datasetId: 'r', kind: 'left', left: 'id', right: 'id', prefix: 'r_' }]), () => ({ rows: [{ id: 0, v: false }], complete: true }))).toEqual([{ id: 0, r_id: 0, r_v: false }, { id: '0' }]);
        expect(() => transformRows(Array(150).fill({ id: 1 }), operationsSchema.parse([{ op: 'join', datasetId: 'r', kind: 'inner', left: 'id', right: 'id' }]), () => ({ rows: Array(150).fill({ id: 1 }), complete: true }))).toThrow();
    });
});
it('handles union, arithmetic, date parts, aggregate families and explicit zero', () => {
    const ops = operationsSchema.parse([{ op: 'union', datasetId: 'more' }, { op: 'derive', as: 'year', field: 'date', fn: 'year' }, { op: 'derive', as: 'double', field: 'n', fn: 'multiply', value: 2 }, { op: 'group', by: ['year'], aggregates: [{ as: 'count', fn: 'count' }, { as: 'distinct', fn: 'countDistinct', field: 'n' }, { as: 'avg', fn: 'avg', field: 'double' }, { as: 'min', fn: 'min', field: 'n' }, { as: 'max', fn: 'max', field: 'n' }] }, { op: 'select', fields: ['count', 'distinct', 'avg', 'min', 'max'] }]);
    expect(transformRows([{ date: '2024-01-01', n: 0 }], ops, () => ({ rows: [{ date: '2024-12-01', n: 8 }], complete: true }))).toEqual([{ count: 2, distinct: 2, avg: 8, min: 0, max: 8 }]);
    expect(() => transformRows([{ n: 0 }], operationsSchema.parse([{ op: 'derive', as: 'bad', field: 'n', fn: 'divide', value: 0 }]), () => { throw Error(); })).toThrow();
});
it('compares and derives across joined fields without model arithmetic', () => {
    const ops = operationsSchema.parse([{ op: 'filter', field: 'a', operator: 'gt', rightField: 'b' }, { op: 'derive', as: 'difference', field: 'a', fn: 'subtract', valueField: 'b' }]);
    expect(transformRows([{ a: 4, b: 1 }, { a: 0, b: 2 }], ops, () => { throw Error(); })).toEqual([{ a: 4, b: 1, difference: 3 }]);
    expect(operationsSchema.safeParse([{ op: 'filter', field: 'a', operator: 'eq', value: 1, rightField: 'b' }]).success).toBe(false);
    expect(() => transformRows([{ a: 4 }], ops, () => { throw Error(); })).toThrow('field');
});
it('rejects anti-join absence when right key coverage is unknown', () => { expect(() => transformRows([{ id: 1 }], operationsSchema.parse([{ op: 'join', datasetId: 'r', kind: 'anti', left: 'id', right: 'id' }]), () => ({ rows: [{ id: null }, {}], complete: true }))).toThrow(); });
it('rejects aggregate overflow and join-prefix overwrites', () => { expect(() => transformRows([{ n: 1e308 }, { n: 1e308 }], operationsSchema.parse([{ op: 'group', by: [], aggregates: [{ as: 'sum', fn: 'sum', field: 'n' }] }]), () => { throw Error(); })).toThrow(); expect(() => transformRows([{ id: 1, right_id: 99 }], operationsSchema.parse([{ op: 'join', datasetId: 'r', kind: 'inner', left: 'id', right: 'id' }]), () => ({ rows: [{ id: 1 }], complete: true }))).toThrow('prefix'); });
it('uses Brazil calendar for timestamps and literal calendar for dates; rejects rollover dates', () => { const ops = operationsSchema.parse([{ op: 'derive', field: 'd', as: 'day', fn: 'day' }]); expect(transformRows([{ d: '2025-01-01T01:00:00Z' }, { d: '2025-01-01' }], ops, () => { throw Error(); })).toEqual([{ d: '2025-01-01T01:00:00Z', day: 31 }, { d: '2025-01-01', day: 1 }]); expect(() => transformRows([{ d: '2025-02-30' }], ops, () => { throw Error(); })).toThrow(); });
it('isNull false matches present non-null values only', () => { expect(transformRows([{}, { n: null }, { n: 0 }], operationsSchema.parse([{ op: 'filter', field: 'n', operator: 'isNull', value: false }]), () => { throw Error(); })).toEqual([{ n: 0 }]); });
