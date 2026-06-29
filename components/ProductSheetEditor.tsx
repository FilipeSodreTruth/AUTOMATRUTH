"use client";

import Link from "next/link";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { StatusBadge } from "@/components/Badges";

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
};

// Campos editaveis que vao pro POST /api/products/[id]/sheet-data (parcial).
// O "title" e tratado a parte (endpoint /title). "all" no paste = essas 6 colunas.
const EDITABLE: Array<{ key: keyof SheetRow; label: string; w: string }> = [
  { key: "sku", label: "SKU", w: "w-32" },
  { key: "gtin", label: "GTIN", w: "w-40" },
  { key: "brand", label: "Marca", w: "w-36" },
  { key: "ncm", label: "NCM", w: "w-28" },
  { key: "price", label: "Preço", w: "w-24" },
  { key: "stock", label: "Estoque", w: "w-20" }
];

type RowState = "idle" | "saving" | "saved" | "error";

export function ProductSheetEditor({ products }: { products: SheetRow[] }) {
  const [rows, setRows] = useState<SheetRow[]>(products);
  const [saved, setSaved] = useState<Record<string, SheetRow>>(() => Object.fromEntries(products.map((p) => [p.id, p])));
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});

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
    if (!row || row[key] === saved[id]?.[key]) return;
    const value = row[key];
    if (await post(id, "sheet-data", { [key]: value })) {
      setSaved((s) => ({ ...s, [id]: { ...s[id], [key]: value } }));
    }
  }

  async function commitTitle(id: string) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.title === saved[id]?.title || !row.title.trim()) return;
    if (await post(id, "title", { title: row.title })) {
      setSaved((s) => ({ ...s, [id]: { ...s[id], title: row.title } }));
    }
  }

  // Colar do Excel a partir de uma celula das 6 editaveis (direita/baixo) -> salva por produto.
  async function handlePaste(e: React.ClipboardEvent, startRowIndex: number, startColKey: keyof SheetRow) {
    const text = e.clipboardData.getData("text");
    if (!text || (!text.includes("\t") && !text.includes("\n"))) return;
    e.preventDefault();
    const startCol = EDITABLE.findIndex((c) => c.key === startColKey);
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    const next = [...rows];
    const changes: Record<string, Partial<SheetRow>> = {};
    lines.forEach((line, r) => {
      const target = next[startRowIndex + r];
      if (!target) return;
      const updated = { ...target };
      line.split("\t").forEach((cell, c) => {
        const col = EDITABLE[startCol + c];
        if (!col) return;
        updated[col.key] = cell.trim();
        changes[updated.id] = { ...(changes[updated.id] || {}), [col.key]: cell.trim() };
      });
      next[startRowIndex + r] = updated;
    });
    setRows(next);
    for (const [id, fields] of Object.entries(changes)) {
      if (await post(id, "sheet-data", fields)) setSaved((s) => ({ ...s, [id]: { ...s[id], ...fields } }));
    }
  }

  function statusCell(id: string) {
    const st = rowState[id];
    if (st === "saving") return <span className="text-xs text-slate-400">salvando…</span>;
    if (st === "saved") return <span className="text-xs font-semibold text-emerald-600">✓ salvo</span>;
    if (st === "error") return <span className="text-xs font-semibold text-red-600" title={rowError[id]}>erro</span>;
    return null;
  }

  const cellInput =
    "w-full rounded-sm border border-slate-200 bg-white px-2 py-1 text-sm focus:border-teal-500 focus:ring-1 focus:ring-teal-500 focus:outline-none";

  return (
    <div className="rounded-lg border border-slate-300 bg-white shadow-sm">
      <p className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        📝 <strong>Planilha editável</strong> — clique numa célula, edite e tecle <strong>Enter</strong> (ou clique fora) para salvar no produto. Dá pra <strong>colar do Excel</strong> (bloco) numa célula.
      </p>
      <div className="overflow-auto">
        <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
          <thead className="bg-slate-100 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="border border-slate-200 px-3 py-2">Título do produto</th>
              {EDITABLE.map((c) => <th key={c.key} className="border border-slate-200 px-3 py-2">{c.label}</th>)}
              <th className="border border-slate-200 px-3 py-2">Status</th>
              <th className="border border-slate-200 px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={row.id} className="hover:bg-slate-50/50">
                {/* Titulo: editavel (salva no titleSeo da IA, ou no nome se nao houver) + abrir produto */}
                <td className="border border-slate-200 px-1.5 py-1">
                  <div className="flex items-center gap-1">
                    <input
                      value={row.title}
                      onChange={(e) => setCell(row.id, "title", e.target.value)}
                      onBlur={() => commitTitle(row.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      className={`${cellInput} min-w-[260px] flex-1`}
                    />
                    <Link href={`/products/${row.id}`} title="Abrir produto" className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                      <ExternalLink size={14} />
                    </Link>
                  </div>
                </td>
                {EDITABLE.map((c) => (
                  <td key={c.key} className="border border-slate-200 px-1.5 py-1">
                    <input
                      value={row[c.key]}
                      onChange={(e) => setCell(row.id, c.key, e.target.value)}
                      onBlur={() => commit(row.id, c.key)}
                      onPaste={(e) => handlePaste(e, rowIndex, c.key)}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      inputMode={c.key === "price" || c.key === "stock" || c.key === "gtin" ? "numeric" : undefined}
                      className={`${cellInput} ${c.w}`}
                    />
                  </td>
                ))}
                <td className="border border-slate-200 bg-slate-50/60 px-3 py-1"><StatusBadge status={row.status} /></td>
                <td className="border border-slate-200 bg-slate-50/60 px-3 py-1">{statusCell(row.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="px-4 py-6 text-sm text-slate-500">Nenhum produto neste filtro.</p>}
    </div>
  );
}
