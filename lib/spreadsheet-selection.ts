import { emptyCanonicalRow, parseDelimited, type SheetRow } from "./spreadsheet-grid";

export type CellPosition = { row: number; col: number };
export type CellSelection = { anchor: CellPosition; focus: CellPosition };

export function selectionBounds({ anchor, focus }: CellSelection) {
  return {
    top: Math.min(anchor.row, focus.row), bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.col, focus.col), right: Math.max(anchor.col, focus.col)
  };
}

export function containsCell(selection: CellSelection, cell: CellPosition) {
  const b = selectionBounds(selection);
  return cell.row >= b.top && cell.row <= b.bottom && cell.col >= b.left && cell.col <= b.right;
}

export function selectionToTsv(rows: SheetRow[], columns: string[], selection: CellSelection): string {
  const b = selectionBounds(selection);
  return rows.slice(b.top, b.bottom + 1).map(row => columns.slice(b.left, b.right + 1).map(column => {
    const value = row[column] ?? "";
    return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join("\t")).map(line => line === "" ? '""' : line).join("\n");
}

export function parseClipboard(text: string): string[][] {
  return parseDelimited(text, "\t", true);
}

export function clearSelection(rows: SheetRow[], columns: string[], selection: CellSelection): SheetRow[] {
  return fillSelection(rows, columns, selection, "");
}

function fillSelection(rows: SheetRow[], columns: string[], selection: CellSelection, value: string) {
  const b = selectionBounds(selection);
  return rows.map((row, index) => index < b.top || index > b.bottom ? row : {
    ...row, ...Object.fromEntries(columns.slice(b.left, b.right + 1).map(column => [column, value]))
  });
}

export function pasteSelection(rows: SheetRow[], columns: string[], selection: CellSelection, matrix: string[][]): { rows: SheetRow[]; selection: CellSelection } {
  if (!matrix.length) return { rows, selection };
  if (matrix.length === 1 && matrix[0].length === 1) {
    return { rows: fillSelection(rows, columns, selection, matrix[0][0]), selection };
  }
  const start = selection.anchor;
  const width = Math.max(...matrix.map(row => row.length));
  if (start.col + width > columns.length) {
    throw new Error("O bloco ultrapassa a última coluna. Selecione uma célula mais à esquerda ou copie menos colunas.");
  }
  const next = [...rows];
  while (next.length < start.row + matrix.length) next.push(emptyCanonicalRow());
  matrix.forEach((cells, offset) => {
    const target = { ...next[start.row + offset] };
    for (let col = 0; col < width; col++) target[columns[start.col + col]] = cells[col] ?? "";
    next[start.row + offset] = target;
  });
  return { rows: next, selection: { anchor: start, focus: { row: start.row + matrix.length - 1, col: start.col + width - 1 } } };
}
