"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/Badges";

// Linha enxuta do produto (so o que a planilha mostra/edita).
export type SheetRow = {
  id: string;
  originalName: string;
  status: string;
  sku: string;
  gtin: string;
  brand: string;
  ncm: string;
  price: string;
  stock: string;
};

// Campos editaveis (mapeiam pro POST /api/products/[id]/sheet-data, que e parcial).
const EDITABLE: Array<{ key: keyof SheetRow; label: string; width: string }> = [
  { key: "sku", label: "SKU", width: "w-32" },
  { key: "gtin", label: "GTIN", width: "w-40" },
  { key: "brand", label: "Marca", width: "w-36" },
  { key: "ncm", label: "NCM", width: "w-28" },
  { key: "price", label: "Preço", width: "w-24" },
  { key: "stock", label: "Estoque", width: "w-20" }
];

type RowState = "idle" | "saving" | "saved" | "error";

export function ProductSheetEditor({ products }: { products: SheetRow[] }) {
  const [rows, setRows] = useState<SheetRow[]>(products);
  // Snapshot do ultimo valor salvo (pra so salvar quando muda) + estado por linha.
  const [saved, setSaved] = useState<Record<string, SheetRow>>(() => Object.fromEntries(products.map((p) => [p.id, p])));
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});

  function setCell(id: string, key: keyof SheetRow, value: string) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  }

  async function commit(id: string, key: keyof SheetRow) {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const value = row[key];
    if (value === saved[id]?.[key]) return; // nao mudou
    setRowState((s) => ({ ...s, [id]: "saving" }));
    setRowError((e) => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(`/api/products/${id}/sheet-data`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ [key]: value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setSaved((s) => ({ ...s, [id]: { ...(s[id] ?? row), [key]: value } }));
      setRowState((s) => ({ ...s, [id]: "saved" }));
    } catch (err) {
      setRowState((s) => ({ ...s, [id]: "error" }));
      setRowError((e) => ({ ...e, [id]: err instanceof Error ? err.message : "Falha ao salvar." }));
    }
  }

  function statusCell(id: string) {
    const st = rowState[id];
    if (st === "saving") return <span className="text-xs text-slate-400">salvando…</span>;
    if (st === "saved") return <span className="text-xs font-semibold text-emerald-600">✓ salvo</span>;
    if (st === "error") return <span className="text-xs font-semibold text-red-600" title={rowError[id]}>erro</span>;
    return null;
  }

  return (
    <div className="overflow-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[1000px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-3 py-2">Produto</th>
            {EDITABLE.map((c) => <th key={c.key} className="px-3 py-2">{c.label}</th>)}
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id} className="align-middle hover:bg-slate-50/60">
              <td className="max-w-[260px] px-3 py-1.5">
                <Link href={`/products/${row.id}`} className="font-medium text-slate-900 hover:underline" title={row.originalName}>
                  <span className="line-clamp-1 block">{row.originalName}</span>
                </Link>
              </td>
              {EDITABLE.map((c) => (
                <td key={c.key} className="px-2 py-1.5">
                  <input
                    value={row[c.key]}
                    onChange={(e) => setCell(row.id, c.key, e.target.value)}
                    onBlur={() => commit(row.id, c.key)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                    inputMode={c.key === "price" || c.key === "stock" || c.key === "gtin" ? "numeric" : undefined}
                    className={`${c.width} rounded border border-transparent bg-transparent px-2 py-1 text-sm hover:border-slate-200 focus:border-teal-400 focus:bg-white focus:outline-none`}
                  />
                </td>
              ))}
              <td className="px-3 py-1.5"><StatusBadge status={row.status} /></td>
              <td className="px-3 py-1.5">{statusCell(row.id)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="px-4 py-6 text-sm text-slate-500">Nenhum produto neste filtro.</p>}
    </div>
  );
}
