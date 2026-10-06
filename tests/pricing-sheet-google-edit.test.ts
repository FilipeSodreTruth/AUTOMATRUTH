import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

function setup() {
  const cells = new Map<string, unknown>([['3:15', '✏ Preço de venda'], ['3:43', 'aux: preço salvo (script)']]);
  const formulas = new Map<string, string>();
  const sheet: any = {
    getLastRow: () => 6,
    getRange: (r: number | string, c?: number, rows = 1) => {
      if (r === 'O3') { r = 3; c = 15; }
      if (r === 'AQ3') { r = 3; c = 43; }
      const key = `${r}:${c}`;
      return {
        getValue: () => cells.get(key) ?? '', getFormula: () => formulas.get(key) ?? '',
        setValue: (v: unknown) => cells.set(key, v),
        setFormula: (v: string) => { formulas.set(key, v); cells.delete(key); },
        clearContent: () => { for (let i = 0; i < rows; i++) cells.delete(`${Number(r) + i}:${c}`); }
      };
    }
  };
  const context: any = {};
  runInNewContext(readFileSync('scripts/google-sheets/precificacao.gs', 'utf8'), context);
  const edit = (row: number, col: number, value: unknown, rows = 1) => {
    for (let i = 0; i < rows; i++) { cells.set(`${row+i}:${col}`, value); formulas.delete(`${row+i}:${col}`); }
    context.onEdit({ range: { getSheet: () => sheet, getColumn: () => col, getLastColumn: () => col, getRow: () => row, getLastRow: () => row+rows-1 } });
  };
  return { cells, formulas, edit };
}
describe('Google Sheets editing bridge', () => {
  it('preco direto guarda manual e restaura formula; margem individual remove manual', () => {
    const { cells, formulas, edit } = setup();
    edit(4, 15, 40);
    expect(cells.get('4:42')).toBe(40);
    expect(formulas.get('4:15')).toContain('ISNUMBER($AP4)');
    edit(4, 20, 0.2);
    expect(cells.has('4:42')).toBe(false);
    expect(formulas.get('4:15')).toContain('$AM4');
  });
  it('margem global volta todas as linhas para automatico, incluindo precos manuais', () => {
    const { cells, formulas, edit } = setup();
    edit(4, 15, 40, 3);
    edit(4, 20, 0.16);
    edit(2, 20, 0.2);
    expect(cells.has('4:20')).toBe(false);
    for (let r=4;r<=6;r++) { expect(cells.has(`${r}:42`)).toBe(false); expect(formulas.has(`${r}:15`)).toBe(true); }
  });
  it('imposto preserva preco manual e apagar preco retoma automatico', () => {
    const { cells, formulas, edit } = setup();
    edit(4, 15, 40); const original = formulas.get('4:15');
    edit(2, 10, 0.1);
    expect(cells.get('4:42')).toBe(40); expect(formulas.get('4:15')).toBe(original);
    edit(4, 15, ''); expect(cells.get('4:42')).toBe(''); expect(formulas.get('4:15')).toBe(original);
  });
  it('preco zero e colagem em varias linhas preservam a formula', () => {
    const { cells, formulas, edit } = setup(); edit(4, 15, 0, 2);
    expect(cells.get('4:42')).toBe(0); expect(cells.get('5:42')).toBe(0);
    expect(formulas.has('4:15')).toBe(true); expect(formulas.has('5:15')).toBe(true);
  });
});
