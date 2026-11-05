"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Maximize2, Save, Undo2, Redo2 } from "lucide-react";
import type { SheetRow as BaseProductRow } from "@/components/ProductSheetEditor";
type ProductRow = BaseProductRow & { originalName?: string; blingAttributes?: string };
import type { SheetRow } from "@/lib/spreadsheet-grid";
import { useSpreadsheetSelection } from "@/components/useSpreadsheetSelection";
import { clearSelection, containsCell, selectionBounds, type CellSelection } from "@/lib/spreadsheet-selection";
import { groupSheetFamilies } from "@/lib/product-sheet-families";
import { normalizeRelationType } from "@/lib/relation-type";
import { normalizeBlingAttributes } from "@/lib/bling-variation-attributes";

const FIELDS = [
  ["relationType", "Tipo", 140], ["title", "Produto", 390], ["blingAttributes", "Atributos no Bling", 240],
  ["sku", "SKU", 125], ["parentSku", "SKU pai", 125], ["gtin", "GTIN", 150], ["brand", "Marca", 130],
  ["ncm", "NCM", 105], ["price", "Preço", 90], ["stock", "Estoque", 85], ["cost", "Custo", 90],
  ["pesoLiquido", "Peso líquido", 105], ["pesoBruto", "Peso bruto", 105], ["largura", "Largura", 90],
  ["altura", "Altura", 90], ["profundidade", "Profundidade", 110]
] as const;
const COLUMNS = FIELDS.map(f => f[0]);
const letter = (i: number) => String.fromCharCode(65 + i);
const typeLabel = (v: string) => normalizeRelationType(v) === "parent" ? "Produto Principal" : normalizeRelationType(v) === "variation" ? "Variação" : "Produto Simples";

export function ProductCatalogSpreadsheet({ products }: { products: ProductRow[] }) {
  const initial = useMemo<SheetRow[]>(() => groupSheetFamilies(products).flatMap(g => [g.root, ...g.children]).map(p => ({
    ...Object.fromEntries(COLUMNS.map(key => [key, key === "relationType" ? typeLabel(p.relationType) : String(p[key] ?? "")])), id: p.id
  })), [products]);
  const [rows, setRows] = useState<SheetRow[]>(initial);
  const full = useRef<SheetRow[]>(initial);
  const baseline = useRef(new Map(initial.map(r => [r.id, { ...r }])));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (full.current.some(r => COLUMNS.some(k => r[k] !== baseline.current.get(r.id)?.[k]))) {
      setNotice("O catálogo foi atualizado. Salve suas edições antes de recarregar para receber os dados novos.");
      return;
    }
    full.current = initial;
    baseline.current = new Map(initial.map(r => [r.id, { ...r }]));
    setRows(initial); setCollapsed(new Set());
  }, [initial]);
  const [formula, setFormula] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const headingDrag = useRef<{ kind: "row" | "column"; index: number } | null>(null);
  const changeRows = (next: SheetRow[]) => {
    if (next.length !== rows.length || next.some(r => !r.id)) { setNotice("O bloco ultrapassa as linhas existentes. Cole um bloco menor; nenhum produto foi alterado."); return false; }
    const byId = new Map(next.map(r => [r.id, r]));
    full.current = full.current.map(r => byId.get(r.id) ?? r);
    setRows(next); setRevision(n => n + 1);
    return true;
  };
  const grid = useSpreadsheetSelection({ rows, columns: COLUMNS, onChange: changeRows, onNotice: setNotice });
  const bounds = selectionBounds(grid.selection);
  const current = rows[grid.selection.anchor.row];
  const key = COLUMNS[grid.selection.anchor.col];
  const address = `${letter(bounds.left)}${bounds.top + 2}${bounds.left !== bounds.right || bounds.top !== bounds.bottom ? `:${letter(bounds.right)}${bounds.bottom + 2}` : ""}`;
  const dirty = full.current.filter(r => COLUMNS.some(k => r[k] !== baseline.current.get(r.id)?.[k]));
  useEffect(() => { setFormula(current?.[key] ?? ""); }, [current, key]);
  useEffect(() => {
    const stop = () => { headingDrag.current = null; };
    const leave = (e: BeforeUnloadEvent) => { if (full.current.some(r => COLUMNS.some(k => r[k] !== baseline.current.get(r.id)?.[k]))) { e.preventDefault(); e.returnValue = ""; } };
    const navigate = (e: Event) => {
      if (full.current.some(r => COLUMNS.some(k => r[k] !== baseline.current.get(r.id)?.[k])) && !window.confirm("Há alterações não salvas na planilha. Sair e descartar essas alterações?")) e.preventDefault();
    };
    window.addEventListener("catalog:before-navigate", navigate);
    window.addEventListener("pointerup", stop); window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("pointerup", stop); window.removeEventListener("beforeunload", leave); window.removeEventListener("catalog:before-navigate", navigate); };
  }, []);
  const parents = new Map(full.current.filter(r => normalizeRelationType(r.relationType) === "parent").map(r => [r.sku, r.id]));
  const visible = (all: SheetRow[], hidden: Set<string>) => all.filter(r => normalizeRelationType(r.relationType) !== "variation" || !hidden.has(parents.get(r.parentSku) ?? ""));
  function toggle(id: string) {
    const next = new Set(collapsed); if (next.has(id)) next.delete(id); else next.add(id);
    setCollapsed(next); setRows(visible(full.current, next));
  }
  function selectHeader(kind: "row" | "column", index: number, extend = false) {
    const anchor = headingDrag.current?.index ?? (extend ? (kind === "row" ? grid.selection.anchor.row : grid.selection.anchor.col) : index);
    const selection: CellSelection = kind === "column"
      ? { anchor: { row: 0, col: anchor }, focus: { row: rows.length - 1, col: index } }
      : { anchor: { row: anchor, col: 0 }, focus: { row: index, col: COLUMNS.length - 1 } };
    grid.selectRange(selection);
  }
  async function save() {
    setSaving(true); setNotice(null);
    const errors: string[] = [];
    const request = async (id: string, path: string, body: unknown) => {
      const response = await fetch(`/api/products/${id}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
    };
    // Pais primeiro: renomear um SKU atualiza o vínculo das filhas na API.
    const priority = (row: SheetRow) => normalizeRelationType(row.relationType) === "parent" ? 0 : normalizeRelationType(baseline.current.get(row.id)?.relationType) === "parent" ? 2 : 1;
    const pending = dirty.map<SheetRow>(row => ({ ...row, sku: row.sku.trim(), parentSku: row.parentSku.trim() })).sort((a, b) => priority(a) - priority(b));
    try {
      // Valida o lote antes da primeira escrita.
      if (pending.some(r => r.sku !== baseline.current.get(r.id)?.sku)) {
        const codes = new Set<string>();
        for (const r of full.current) {
          const code = r.sku.trim();
          if (codes.has(code)) throw new Error(`SKU duplicado no lote: ${code}. Nenhuma alteração foi salva.`);
          codes.add(code);
        }
        for (const r of pending) {
          if (r.sku !== baseline.current.get(r.id)?.sku && [...baseline.current.values()].some(other => other.id !== r.id && other.sku.trim() === r.sku.trim())) {
            throw new Error(`O SKU ${r.sku} já pertence a outro produto. Para trocar SKUs entre produtos, use Atualizar pela planilha (CSV), que valida a troca em conjunto. Nenhuma alteração foi salva.`);
          }
        }
      }
      for (const row of pending) {
        if (!normalizeRelationType(row.relationType)) throw new Error(`${row.sku}: tipo inválido.`);
        if (!row.title.trim() || !row.sku.trim()) throw new Error("Nome e SKU não podem ficar vazios.");
        normalizeBlingAttributes(row.blingAttributes);
        if (normalizeRelationType(row.relationType) === "variation" && !row.parentSku.trim()) throw new Error(`${row.sku}: informe o SKU pai.`);
      }
      const normalized = new Map(pending.map(row => [row.id, row]));
      full.current = full.current.map(row => normalized.get(row.id) ?? row);
      for (const row of pending) {
        const before = baseline.current.get(row.id)!;
        try {
          const fields: Record<string, string> = {};
          for (const k of COLUMNS) if (k !== "title" && row[k] !== before[k]) fields[k] = row[k];
          if ("relationType" in fields || "parentSku" in fields) { fields.relationType = normalizeRelationType(row.relationType)!; fields.parentSku = fields.relationType === "variation" ? row.parentSku : ""; }
          if (Object.keys(fields).length) {
            await request(row.id, "sheet-data", fields);
            // Preserva edições na filha que apontam explicitamente para outro pai.
            if (before.sku !== row.sku && normalizeRelationType(before.relationType) === "parent") {
              full.current = full.current.map(child => child.parentSku === before.sku ? { ...child, parentSku: row.sku } : child);
              for (const child of baseline.current.values()) if (child.parentSku === before.sku) child.parentSku = row.sku;
              for (const child of pending) if (child.parentSku === before.sku) child.parentSku = row.sku;
            }
            baseline.current.set(row.id, { ...before, ...Object.fromEntries(COLUMNS.filter(k => k !== "title").map(k => [k, row[k]])) });
          }
          if (row.title !== before.title) { await request(row.id, "title", { title: row.title }); baseline.current.set(row.id, { ...baseline.current.get(row.id)!, title: row.title }); }
        } catch (error) { errors.push(`${row.sku}: ${error instanceof Error ? error.message : "Falha ao salvar"}`); }
      }
      setRows(visible(full.current, collapsed)); setRevision(n => n + 1);
      setNotice(errors.length ? `Algumas alterações não foram salvas: ${errors.join(" | ")}` : "Alterações salvas.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Não foi possível salvar."); }
    finally { setSaving(false); }
  }
  const section = (r: SheetRow) => normalizeRelationType(r.relationType) === "simple" ? "Produtos simples" : "Produtos com variações";
  return <div className="catalog-sheet" ref={host} data-revision={revision}>
    <div className="catalog-toolbar">
      <button type="button" onClick={save} disabled={saving || !dirty.length}><Save size={15} />{saving ? "Salvando…" : "Salvar alterações"}</button>
      <span role="status">{dirty.length ? `${dirty.length} produtos alterados` : "Todas as alterações salvas"}</span>
      <button type="button" onClick={grid.undo} disabled={!grid.canUndo || saving} aria-label="Desfazer"><Undo2 size={15} /></button>
      <button type="button" onClick={grid.redo} disabled={!grid.canRedo || saving} aria-label="Refazer"><Redo2 size={15} /></button>
      <button type="button" onClick={() => { const next = collapsed.size ? new Set<string>() : new Set(parents.values()); setCollapsed(next); setRows(visible(full.current, next)); }} disabled={saving}>{collapsed.size ? "Expandir grupos" : "Recolher grupos"}</button>
      <button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void host.current?.requestFullscreen(); }}><Maximize2 size={15} /> Tela cheia</button>
    </div>
    <div className="catalog-formula"><output>{address}</output><span>fx</span><input aria-label="Conteúdo da célula" value={formula} disabled={saving || !current} onChange={e => setFormula(e.target.value)} onBlur={() => { if (current && formula !== current[key]) grid.changeRows(rows.map((r, i) => i === grid.selection.anchor.row ? { ...r, [key]: formula } : r)); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></div>
    {notice && <p className="catalog-notice" role="status">{notice}</p>}
    <div className="catalog-scroll" inert={saving}>
      <table role="grid" aria-label="Planilha de produtos" ref={grid.tableRef} onKeyDown={grid.onKeyDown} onCopy={grid.onCopy} onPaste={grid.onPaste}
        onCut={e => { grid.onCopy(e); if (e.isDefaultPrevented()) grid.changeRows(clearSelection(rows, COLUMNS, grid.selection)); }}>
        <colgroup><col style={{ width: 48 }} />{FIELDS.map(([k, , width]) => <col key={k} style={{ width }} />)}</colgroup>
        <thead><tr><th className="catalog-number"><button type="button" aria-label="Selecionar tudo" onClick={() => grid.selectRange({ anchor: { row: 0, col: 0 }, focus: { row: rows.length - 1, col: COLUMNS.length - 1 } })}>▧</button></th>{FIELDS.map(([k, label], col) => <th key={k} scope="col" onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); selectHeader("column", col, e.shiftKey); headingDrag.current = { kind: "column", index: e.shiftKey ? grid.selection.anchor.col : col }; }} onPointerOver={e => { if (headingDrag.current?.kind === "column" && e.buttons) selectHeader("column", col); }}><span className="catalog-letter">{letter(col)}</span>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, rowIndex) => <FragmentRow key={row.id} sectionTitle={rowIndex === 0 || section(rows[rowIndex - 1]) !== section(row) ? section(row) : null}>
          <tr data-product-id={row.id} data-kind={normalizeRelationType(row.relationType)}><th className="catalog-number" scope="row" onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); selectHeader("row", rowIndex, e.shiftKey); headingDrag.current = { kind: "row", index: e.shiftKey ? grid.selection.anchor.row : rowIndex }; }} onPointerOver={e => { if (headingDrag.current?.kind === "row" && e.buttons) selectHeader("row", rowIndex); }}>{rowIndex + 2}</th>
            {FIELDS.map(([column], colIndex) => {
              const cell = { row: rowIndex, col: colIndex };
              const { editing, ...editor } = grid.editorProps(cell);
              const active = grid.selection.anchor.row === rowIndex && grid.selection.anchor.col === colIndex;
              return <td key={column} {...grid.cellProps(cell)} data-active={active} className={containsCell(grid.selection, cell) ? "catalog-selected" : ""}>
                {column === "title" && normalizeRelationType(row.relationType) === "parent" && <button type="button" className="catalog-group-toggle" onClick={() => toggle(row.id)} aria-label={`${collapsed.has(row.id) ? "Expandir" : "Recolher"} ${row.sku}`}>{collapsed.has(row.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>}
                {editing ? <input {...editor} aria-label={`Editar ${column} linha ${rowIndex + 2}`} /> : <span className={column === "title" && normalizeRelationType(row.relationType) === "variation" ? "catalog-child" : ""}>{row[column] || ""}</span>}
              </td>;
            })}
          </tr>
        </FragmentRow>)}</tbody>
      </table>
    </div>
    <div className="catalog-status">Arraste para selecionar · Shift + setas amplia a seleção · Clique na letra ou no número para selecionar colunas ou linhas · Ctrl/Cmd+C e Ctrl/Cmd+V · Duplo clique ou F2 para editar · {rows.length} linhas</div>
  </div>;
}

function FragmentRow({ children, sectionTitle }: { children: React.ReactNode; sectionTitle: string | null }) {
  return <>{sectionTitle && <tr className="catalog-section"><th colSpan={FIELDS.length + 1}>{sectionTitle}</th></tr>}{children}</>;
}
