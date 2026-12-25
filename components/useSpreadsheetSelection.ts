"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from "react";
import type { SheetRow } from "@/lib/spreadsheet-grid";
import { clearSelection, containsCell, parseClipboard, pasteSelection, selectionToTsv, type CellPosition, type CellSelection } from "@/lib/spreadsheet-selection";

const origin = { row: 0, col: 0 };
const sameCell = (a: CellPosition, b: CellPosition) => a.row === b.row && a.col === b.col;
type Editor = { cell: CellPosition; value: string };

export function useSpreadsheetSelection({ rows, columns, onChange, onNotice }: {
  rows: SheetRow[]; columns: string[]; onChange: (rows: SheetRow[]) => void | boolean; onNotice: (notice: string | null) => void;
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [selection, setSelection] = useState<CellSelection>({ anchor: origin, focus: origin });
  const [editor, setEditor] = useState<Editor | null>(null);
  const editorRef = useRef(editor);
  const dragging = useRef(false);
  const history = useRef<{ rows: SheetRow[]; past: SheetRow[][]; future: SheetRow[][] }>({ rows, past: [], future: [] });

  // Conteúdo substituído pelo formulário (IA, drop externo) inicia outro histórico.
  useEffect(() => {
    if (rows !== history.current.rows) {
      history.current = { rows, past: [], future: [] };
      setEditor(null); editorRef.current = null;
      setSelection({ anchor: origin, focus: origin });
    }
  }, [rows]);

  useEffect(() => {
    const stop = () => { dragging.current = false; };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
    };
  }, []);

  const clamp = (cell: CellPosition): CellPosition => ({
    row: Math.max(0, Math.min(cell.row, rows.length - 1)),
    col: Math.max(0, Math.min(cell.col, columns.length - 1))
  });
  const selected = { anchor: clamp(selection.anchor), focus: clamp(selection.focus) };

  function focusCell(cell: CellPosition) {
    const element = tableRef.current?.querySelector<HTMLElement>(`[data-cell="${cell.row}:${cell.col}"]`);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  function changeRows(next: SheetRow[]) {
    const current = history.current;
    // Não cria entradas vazias (Escape, editor sem mudanças, limpar célula vazia).
    if (next === current.rows || JSON.stringify(next) === JSON.stringify(current.rows)) return true;
    // Catalogos existentes podem rejeitar linhas novas. Um bloco recusado nao
    // pode entrar no historico nem contaminar a proxima edicao.
    if (onChange(next) === false) return false;
    current.past = [...current.past, current.rows].slice(-100);
    current.future = [];
    current.rows = next;
    return true;
  }

  function undo(redo = false) {
    const current = history.current;
    const source = redo ? current.future : current.past;
    const destination = redo ? current.past : current.future;
    const next = source.pop();
    if (next) {
      destination.push(current.rows); current.rows = next; onChange(next);
    }
  }

  function finishEditing(commit: boolean) {
    const editing = editorRef.current;
    if (!editing) return;
    editorRef.current = null; setEditor(null);
    if (commit) {
      changeRows(history.current.rows.map((row, index) => index === editing.cell.row
        ? { ...row, [columns[editing.cell.col]]: editing.value } : row));
    }
  }

  function startEditing(cell: CellPosition, value = rows[cell.row]?.[columns[cell.col]] ?? "") {
    const next = { cell, value };
    editorRef.current = next; setEditor(next);
    setSelection({ anchor: cell, focus: cell });
  }

  // Executa apenas ao abrir o editor: alterar o texto não reposiciona o cursor.
  const editingRow = editor?.cell.row;
  const editingCol = editor?.cell.col;
  useEffect(() => {
    if (editingRow === undefined || editingCol === undefined) return;
    const input = tableRef.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[data-cell="${editingRow}:${editingCol}"] [data-editor]`);
    input?.focus({ preventScroll: true });
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) input.setSelectionRange(input.value.length, input.value.length);
  }, [editingRow, editingCol]);

  function setCellValue(cell: CellPosition, value: string) {
    if (editorRef.current && sameCell(editorRef.current.cell, cell)) {
      const next = { cell, value };
      editorRef.current = next; setEditor(next);
    } else {
      changeRows(history.current.rows.map((row, index) => index === cell.row ? { ...row, [columns[cell.col]]: value } : row));
    }
  }

  function move(key: string, shift: boolean, from = selected.anchor) {
    let target = { ...from };
    if (key === "Tab") {
      const index = from.row * columns.length + from.col + (shift ? -1 : 1);
      if (index < 0 || index >= rows.length * columns.length) return false;
      target = { row: Math.floor(index / columns.length), col: index % columns.length };
    } else if (key === "Enter") target.row += shift ? -1 : 1;
    else if (key === "ArrowUp") target.row--;
    else if (key === "ArrowDown") target.row++;
    else if (key === "ArrowLeft") target.col--;
    else if (key === "ArrowRight") target.col++;
    target = clamp(target);
    const extend = shift && key.startsWith("Arrow");
    setSelection(extend ? { anchor: selected.anchor, focus: target } : { anchor: target, focus: target });
    focusCell(extend ? selected.anchor : target);
    // Durante Shift+setas a extremidade precisa permanecer visível.
    if (extend) tableRef.current?.querySelector<HTMLElement>(`[data-cell="${target.row}:${target.col}"]`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    return true;
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.nativeEvent.isComposing || event.key === "Process") return;
    const editing = editorRef.current;
    if (editing) {
      if (event.key === "Escape") {
        event.preventDefault(); finishEditing(false); focusCell(editing.cell);
      } else if (event.key === "Tab" || event.key === "Enter") {
        if (event.key === "Enter" && event.shiftKey && event.target instanceof HTMLTextAreaElement) return;
        finishEditing(true);
        if (move(event.key, event.shiftKey, editing.cell)) event.preventDefault();
      }
      return;
    }
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === "z") {
      event.preventDefault();
      undo(event.shiftKey);
    } else if (command && event.key.toLowerCase() === "a") {
      event.preventDefault(); setSelection({ anchor: origin, focus: { row: rows.length - 1, col: columns.length - 1 } });
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter"].includes(event.key) && !command && !event.altKey) {
      if (move(event.key, event.shiftKey, event.shiftKey && event.key.startsWith("Arrow") ? selected.focus : selected.anchor)) event.preventDefault();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault(); changeRows(clearSelection(rows, columns, selected));
    } else if (event.key === "Escape") {
      event.preventDefault(); setSelection({ anchor: selected.anchor, focus: selected.anchor });
    } else if (event.key === "F2" || (!command && !event.altKey && event.key.length === 1)) {
      event.preventDefault(); startEditing(selected.anchor, event.key === "F2" ? undefined : event.key);
    }
  }

  function onCopy(event: ClipboardEvent) {
    if (editorRef.current || (event.target as HTMLElement).closest("button")) return;
    event.preventDefault(); event.clipboardData.setData("text/plain", selectionToTsv(rows, columns, selected));
  }

  function onPaste(event: ClipboardEvent) {
    if (editorRef.current || (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    if (text === "") return;
    try {
      const result = pasteSelection(rows, columns, selected, parseClipboard(text));
      if (changeRows(result.rows)) { setSelection(result.selection); onNotice(null); }
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Não foi possível colar o bloco.");
    }
  }

  function cellProps(cell: CellPosition) {
    const active = sameCell(selected.anchor, cell);
    return {
      role: "gridcell" as const,
      "data-cell": `${cell.row}:${cell.col}`,
      "aria-selected": containsCell(selected, cell),
      "aria-colindex": cell.col + 2,
      "aria-label": `Célula da linha ${cell.row + 1}, ${columns[cell.col]}: ${rows[cell.row]?.[columns[cell.col]] ?? ""}`,
      tabIndex: active ? 0 : -1,
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
        if (editorRef.current && sameCell(editorRef.current.cell, cell)) return;
        event.preventDefault(); finishEditing(true); dragging.current = true;
        setSelection(event.shiftKey ? { anchor: selected.anchor, focus: cell } : { anchor: cell, focus: cell });
        focusCell(event.shiftKey ? selected.anchor : cell);
      },
      onPointerOver(event: PointerEvent<HTMLElement>) {
        if (!dragging.current || editorRef.current || event.buttons === 0) return;
        setSelection(previous => ({ anchor: previous.anchor, focus: cell }));
        event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      },
      onDoubleClick(event: React.MouseEvent) {
        if (!(event.target as HTMLElement).closest("button")) startEditing(cell);
      }
    };
  }

  function editorProps(cell: CellPosition) {
    const editing = !!editor && sameCell(editor.cell, cell);
    return {
      "data-editor": true,
      tabIndex: -1,
      value: editing ? editor.value : rows[cell.row]?.[columns[cell.col]] ?? "",
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setCellValue(cell, event.target.value),
      onBlur: () => finishEditing(true),
      editing
    };
  }

  return {
    tableRef, selection: selected, cellProps, editorProps, changeRows, onKeyDown, onCopy, onPaste,
    selectRange: (range: CellSelection) => { finishEditing(true); setSelection(range); focusCell(range.anchor); },
    undo: () => undo(), redo: () => undo(true),
    canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0
  };
}
