"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { productStatusTone } from "@/lib/hud";
import { productStatusLabel } from "@/lib/utils";
import { normalizeRelationType, relationTypeLabels } from "@/lib/relation-type";

// Linha enxuta do produto (o que a planilha mostra/edita).
export type SheetRow = {
  id: string;
  title: string; // titulo efetivo (titleSeo da IA, ou nome do produto)
  status: string;
  sku: string;
  gtin: string;
  brand: string;
  ncm: string;
  price: string;
  stock: string;
  cost: string;
  pesoLiquido: string;
  pesoBruto: string;
  largura: string;
  altura: string;
  profundidade: string;
  relationType: string;
  parentSku: string;
};

// Campos editaveis que vao pro POST /api/products/[id]/sheet-data (parcial).
// O "title" e tratado a parte (endpoint /title).
export const EDITABLE: Array<{ key: keyof SheetRow; label: string }> = [
  { key: "relationType", label: "Tipo de produto" },
  { key: "parentSku", label: "SKU pai" },
  { key: "sku", label: "SKU" },
  { key: "gtin", label: "GTIN" },
  { key: "brand", label: "Marca" },
  { key: "ncm", label: "NCM" },
  { key: "price", label: "Preço" },
  { key: "stock", label: "Estoque" },
  { key: "cost", label: "Custo" },
  { key: "pesoLiquido", label: "Peso líquido" },
  { key: "pesoBruto", label: "Peso bruto" },
  { key: "largura", label: "Largura" },
  { key: "altura", label: "Altura" },
  { key: "profundidade", label: "Profundidade" }
];
const RELATION_COLUMNS = EDITABLE.slice(0, 2);
const DATA_COLUMNS = EDITABLE.slice(2);

// Larguras default em px (mesmas medidas das classes Tailwind antigas), por coluna redimensionavel.
export const DEFAULT_WIDTHS: Record<string, number> = {
  title: 260,
  sku: 128,
  gtin: 160,
  brand: 144,
  ncm: 112,
  price: 96,
  stock: 80,
  cost: 96,
  pesoLiquido: 96,
  pesoBruto: 96,
  largura: 80,
  altura: 80,
  profundidade: 96,
  relationType: 180,
  parentSku: 150
};
export const MIN_COL_WIDTH = 60;
const STATUS_COL_WIDTH = 110;
const INDICATOR_COL_WIDTH = 100;
const PAGE_SIZE = 50;

type RowState = "idle" | "pending" | "saving" | "saved" | "error";

export function ProductSheetEditor({ products }: { products: SheetRow[] }) {
  const [rows, setRows] = useState<SheetRow[]>(products);
  const [saved, setSaved] = useState<Record<string, SheetRow>>(() => Object.fromEntries(products.map((p) => [p.id, p])));
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const pendingFields = useRef<Record<string, Partial<SheetRow>>>({});
  const [widths, setWidths] = useState<Record<string, number>>(DEFAULT_WIDTHS);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageStart = page * PAGE_SIZE;
  const visibleRows = rows.slice(pageStart, pageStart + PAGE_SIZE);

  // Larguras salvas sao por navegador (localStorage) - carrega depois do mount pra nao divergir do SSR.
  useEffect(() => {
    setWidths((current) => {
      const next = { ...current };
      for (const key of Object.keys(DEFAULT_WIDTHS)) {
        const raw = localStorage.getItem(`sheet-col-width:${key}`);
        const n = raw ? Number(raw) : NaN;
        if (Number.isFinite(n) && n >= MIN_COL_WIDTH) next[key] = n;
      }
      return next;
    });
  }, []);

  function startColumnResize(e: React.MouseEvent, key: string) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = widths[key] ?? DEFAULT_WIDTHS[key] ?? 100;
    function onMove(ev: MouseEvent) {
      const next = Math.max(MIN_COL_WIDTH, startWidth + (ev.clientX - startX));
      setWidths((w) => ({ ...w, [key]: next }));
    }
    function onUp() {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      setWidths((w) => {
        localStorage.setItem(`sheet-col-width:${key}`, String(w[key]));
        return w;
      });
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  function setCell(id: string, key: keyof SheetRow, value: string) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  }

  async function post(id: string, path: string, body: unknown): Promise<boolean> {
    setRowState((s) => ({ ...s, [id]: "saving" }));
    setRowError((e) => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(`/api/products/${id}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setRowState((s) => ({ ...s, [id]: "saved" }));
      return true;
    } catch (err) {
      setRowState((s) => ({ ...s, [id]: "error" }));
      setRowError((e) => ({ ...e, [id]: err instanceof Error ? err.message : "Falha ao salvar." }));
      return false;
    }
  }

  async function commit(id: string, key: keyof SheetRow) {
    const row = rows.find((r) => r.id === id);
    if (!row || (row[key] === saved[id]?.[key] && !pendingFields.current[id])) return;
    await saveFields(row, { [key]: row[key] });
  }

  async function saveFields(row: SheetRow, fields: Partial<SheetRow>) {
    const id = row.id;
    // Une o bloco pendente ao proximo ajuste; corrigir o pai nao pode perder
    // SKU/preco/medidas colados que ainda nao foram persistidos.
    const updates = { ...pendingFields.current[id], ...fields };
    pendingFields.current[id] = updates;
    if ("relationType" in updates || "parentSku" in updates) {
      const type = normalizeRelationType(row.relationType);
      if (!type) {
        setRowState((s) => ({ ...s, [id]: "error" }));
        setRowError((e) => ({ ...e, [id]: "Tipo inválido. Use Produto Simples, Produto Principal ou Variação." }));
        return;
      }
      updates.relationType = type;
      updates.parentSku = type === "variation" ? row.parentSku.trim() : "";
      setRows((prev) => prev.map((r) => r.id === id ? { ...r, ...updates } : r));
      if (type === "variation" && !updates.parentSku) {
        setRowState((s) => ({ ...s, [id]: "pending" }));
        setRowError((e) => ({ ...e, [id]: "" }));
        return;
      }
    }
    if (Object.entries(updates).every(([key, value]) => saved[id]?.[key as keyof SheetRow] === value)) {
      setRowState((s) => ({ ...s, [id]: "idle" }));
      setRowError((e) => ({ ...e, [id]: "" }));
      delete pendingFields.current[id];
      return true;
    }
    if (await post(id, "sheet-data", updates)) {
      const oldSku = saved[id]?.sku.trim();
      const newSku = updates.sku?.trim();
      const renamed = oldSku && newSku && oldSku !== newSku;
      setSaved((s) => {
        const next = { ...s, [id]: { ...s[id], ...updates } };
        if (renamed) {
          for (const [childId, child] of Object.entries(next)) {
            if (child.parentSku === oldSku) next[childId] = { ...child, parentSku: newSku };
          }
        }
        return next;
      });
      // Uma resposta antiga nao deve apagar uma edicao mais recente.
      if (pendingFields.current[id] === updates) delete pendingFields.current[id];
      if (renamed) {
        setRows((prev) => prev.map((r) => r.parentSku === oldSku ? { ...r, parentSku: newSku } : r));
        for (const fields of Object.values(pendingFields.current)) {
          if (fields.parentSku === oldSku) fields.parentSku = newSku;
        }
      }
      return true;
    }
    return false;
  }

  async function changeRelationType(row: SheetRow, value: string) {
    const updated = { ...row, relationType: value };
    setCell(row.id, "relationType", value);
    await saveFields(updated, { relationType: value });
  }

  async function commitTitle(id: string) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.title === saved[id]?.title || !row.title.trim()) return;
    if (await post(id, "title", { title: row.title })) {
      setSaved((s) => ({ ...s, [id]: { ...s[id], title: row.title } }));
    }
  }

  // Colar do Excel a partir de uma celula editavel (direita/baixo) -> salva por produto.
  async function handlePaste(e: React.ClipboardEvent, startRowIndex: number, startColKey: keyof SheetRow) {
    const text = e.clipboardData.getData("text");
    if (!text || (startColKey !== "relationType" && !text.includes("\t") && !text.includes("\n"))) return;
    e.preventDefault();
    const startCol = EDITABLE.findIndex((c) => c.key === startColKey);
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    const next = rows.map((row) => ({ ...row }));
    const changes: Record<string, Partial<SheetRow>> = {};
    lines.forEach((line, r) => {
      const target = next[startRowIndex + r];
      if (!target) return;
      const updated = { ...target };
      line.split("\t").forEach((cell, c) => {
        const col = EDITABLE[startCol + c];
        if (!col) return;
        const value = col.key === "relationType" ? normalizeRelationType(cell) ?? cell.trim() : cell.trim();
        updated[col.key] = value;
        changes[updated.id] = { ...(changes[updated.id] || {}), [col.key]: value };
      });
      next[startRowIndex + r] = updated;
    });
    setRows(next);
    // Primeiro promove pais; depois desassocia/reassocia filhos; por ultimo
    // converte os pais antigos, para nao tentar convertê-los com filhos ainda vinculados.
    const priority = (id: string) => {
      const type = normalizeRelationType(next.find((r) => r.id === id)?.relationType);
      if (type === "parent") return 0;
      return normalizeRelationType(saved[id]?.relationType) === "parent" ? 2 : 1;
    };
    const entries = Object.entries(changes).sort(([a], [b]) => priority(a) - priority(b));
    for (const [id, fields] of entries) {
      const oldSku = saved[id]?.sku.trim();
      const newSku = (fields.sku ?? pendingFields.current[id]?.sku)?.trim();
      const success = await saveFields(next.find((r) => r.id === id)!, fields);
      if (success && oldSku && newSku && oldSku !== newSku) {
        // A cascata tambem precisa atualizar o snapshot do bloco ainda por salvar.
        for (const child of next) {
          if (child.parentSku === oldSku) child.parentSku = newSku;
        }
        for (const childFields of Object.values(changes)) {
          if (childFields.parentSku === oldSku) childFields.parentSku = newSku;
        }
      }
    }
  }

  function statusCell(id: string) {
    const st = rowState[id];
    if (st === "pending") return <span className="text-xs" style={{ color: "var(--muted)" }}>Informe o SKU pai para salvar.</span>;
    if (st === "saving") return <span className="text-xs" style={{ color: "var(--muted)" }}>salvando…</span>;
    if (st === "saved") return <span className="text-xs font-semibold" style={{ color: "var(--ok)" }}>✓ salvo</span>;
    if (st === "error") return <span role="alert" className="text-xs font-semibold" style={{ color: "var(--danger)" }}>{rowError[id] || "Erro ao salvar."}</span>;
    return null;
  }

  const cellBorder = "border-[color:var(--line)]";
  const cellInput =
    `w-full rounded-sm border ${cellBorder} px-2 py-1 text-sm focus:border-[color:var(--neon)] focus:ring-1 focus:ring-[color:var(--neon)] focus:outline-none`;

  function editableCell(c: (typeof EDITABLE)[number], row: SheetRow, rowIndex: number) {
    return (
      <td key={c.key} className={`border ${cellBorder} px-1.5 py-1`}>
        {c.key === "relationType" ? (
          <select
            aria-label="Tipo de produto"
            value={row.relationType}
            onChange={(e) => changeRelationType(row, e.target.value)}
            onPaste={(e) => handlePaste(e, rowIndex, c.key)}
            disabled={rowState[row.id] === "saving"}
            style={{ background: "var(--panel)", color: "var(--ink)" }}
            className={cellInput}
          >
            {!normalizeRelationType(row.relationType) && <option value={row.relationType}>{row.relationType || "Selecione o tipo"}</option>}
            <option value="simple">{relationTypeLabels()[0]}</option>
            <option value="parent">{relationTypeLabels()[1]}</option>
            <option value="variation">{relationTypeLabels()[2]}</option>
          </select>
        ) : <input
          aria-label={c.label}
          value={row[c.key]}
          onChange={(e) => setCell(row.id, c.key, e.target.value)}
          onBlur={() => commit(row.id, c.key)}
          onPaste={(e) => handlePaste(e, rowIndex, c.key)}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          disabled={c.key === "parentSku" && (row.relationType !== "variation" || rowState[row.id] === "saving")}
          placeholder={c.key === "parentSku" && row.relationType === "variation" ? "SKU do principal" : undefined}
          inputMode={
            ["price", "stock", "gtin", "cost", "pesoLiquido", "pesoBruto", "largura", "altura", "profundidade"].includes(c.key)
              ? "numeric"
              : undefined
          }
          style={{ background: "var(--panel)", color: "var(--ink)" }}
          className={cellInput}
        />}
      </td>
    );
  }

  function columnHeader(c: (typeof EDITABLE)[number]) {
    return (
      <th key={c.key} className={`relative border ${cellBorder} px-3 py-2`}>
        <span className="block truncate">{c.label}</span>
        <div onMouseDown={(e) => startColumnResize(e, c.key)} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-[color:var(--neon)]" />
      </th>
    );
  }

  return (
    <Panel variant="flat">
      <p className="border-b px-3 py-2 text-xs" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        📝 <strong>Planilha editável</strong> — clique numa célula, edite e tecle <strong>Enter</strong> (ou clique fora) para salvar no produto. Dá pra <strong>colar do Excel</strong> (bloco) numa célula.
        {" "}Para converter em <strong>Variação</strong>, escolha o tipo e informe o <strong>SKU pai</strong> de um Produto Principal deste projeto.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        <span>{rows.length ? pageStart + 1 : 0}–{Math.min(pageStart + PAGE_SIZE, rows.length)} de {rows.length} produtos. A colagem pode continuar nas páginas seguintes.</span>
        {pageCount > 1 && <div className="flex items-center gap-3">
          <button type="button" aria-label="Página anterior" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="rounded border px-3 py-1 disabled:opacity-40" style={{ borderColor: "var(--line)" }}>Anterior</button>
          <span>Página {page + 1} de {pageCount}</span>
          <button type="button" aria-label="Próxima página" disabled={page >= pageCount - 1} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} className="rounded border px-3 py-1 disabled:opacity-40" style={{ borderColor: "var(--line)" }}>Próxima</button>
        </div>}
      </div>
      <div className="overflow-auto">
        <table
          className="border-collapse text-left text-sm"
          style={{
            tableLayout: "fixed",
            width:
              (widths.title ?? DEFAULT_WIDTHS.title) +
              EDITABLE.reduce((sum, c) => sum + (widths[c.key] ?? DEFAULT_WIDTHS[c.key]), 0) +
              STATUS_COL_WIDTH +
              INDICATOR_COL_WIDTH
          }}
        >
          <colgroup>
            {RELATION_COLUMNS.map((c) => <col key={c.key} style={{ width: widths[c.key] ?? DEFAULT_WIDTHS[c.key] }} />)}
            <col style={{ width: widths.title ?? DEFAULT_WIDTHS.title }} />
            {DATA_COLUMNS.map((c) => <col key={c.key} style={{ width: widths[c.key] ?? DEFAULT_WIDTHS[c.key] }} />)}
            <col style={{ width: STATUS_COL_WIDTH }} />
            <col style={{ width: INDICATOR_COL_WIDTH }} />
          </colgroup>
          <thead className="text-xs font-semibold uppercase" style={{ background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              {RELATION_COLUMNS.map(columnHeader)}
              <th className={`relative border ${cellBorder} px-3 py-2`}>
                <span className="block truncate">Título do produto</span>
                <div onMouseDown={(e) => startColumnResize(e, "title")} className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-[color:var(--neon)]" />
              </th>
              {DATA_COLUMNS.map(columnHeader)}
              <th className={`border ${cellBorder} px-3 py-2`}>Status</th>
              <th className={`border ${cellBorder} px-3 py-2`}></th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, visibleIndex) => {
              const rowIndex = pageStart + visibleIndex;
              return (
              <tr key={row.id} className="hover:bg-[color:var(--line)]">
                {RELATION_COLUMNS.map((c) => editableCell(c, row, rowIndex))}
                {/* Titulo: editavel (salva no titleSeo da IA, ou no nome se nao houver) + abrir produto */}
                <td className={`border ${cellBorder} px-1.5 py-1`}>
                  <div className="flex items-center gap-1">
                    <input
                      value={row.title}
                      onChange={(e) => setCell(row.id, "title", e.target.value)}
                      onBlur={() => commitTitle(row.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      style={{ background: "var(--panel)", color: "var(--ink)" }}
                      className={`${cellInput} min-w-0 flex-1`}
                    />
                    <Link
                      href={`/products/${row.id}`}
                      prefetch={false}
                      title="Abrir produto"
                      className="shrink-0 rounded p-1 hover:bg-[color:var(--line)]"
                      style={{ color: "var(--muted)" }}
                    >
                      <ExternalLink size={14} />
                    </Link>
                  </div>
                </td>
                {DATA_COLUMNS.map((c) => editableCell(c, row, rowIndex))}
                <td className={`border ${cellBorder} px-3 py-1`} style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>
                  <Chip tone={productStatusTone(row.status)}>{productStatusLabel(row.status)}</Chip>
                </td>
                <td className={`border ${cellBorder} px-3 py-1`} style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>{statusCell(row.id)}</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="px-4 py-6 text-sm" style={{ color: "var(--muted)" }}>Nenhum produto neste filtro.</p>}
    </Panel>
  );
}
