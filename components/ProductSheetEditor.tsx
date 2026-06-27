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

  // Salva varios campos de UM produto numa requisicao (endpoint e parcial).
  async function saveFields(id: string, fields: Partial<SheetRow>) {
    setRowState((s) => ({ ...s, [id]: "saving" }));
    setRowError((e) => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(`/api/products/${id}/sheet-data`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fields)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setSaved((s) => ({ ...s, [id]: { ...s[id], ...fields } }));
      setRowState((s) => ({ ...s, [id]: "saved" }));
    } catch (err) {
      setRowState((s) => ({ ...s, [id]: "error" }));
      setRowError((e) => ({ ...e, [id]: err instanceof Error ? err.message : "Falha ao salvar." }));
    }
  }

  async function commit(id: string, key: keyof SheetRow) {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    if (row[key] === saved[id]?.[key]) return; // nao mudou
    await saveFields(id, { [key]: row[key] });
  }

  // Colar do Excel/Sheets: a partir da celula focada, preenche pra direita (colunas
  // editaveis) e pra baixo (linhas), salvando 1 requisicao por produto afetado.
  async function handlePaste(e: React.ClipboardEvent, startRowIndex: number, startColKey: keyof SheetRow) {
    const text = e.clipboardData.getData("text");
    if (!text || (!text.includes("\t") && !text.includes("\n"))) return; // valor unico -> cola normal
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
        const val = cell.trim();
        updated[col.key] = val;
        changes[updated.id] = { ...(changes[updated.id] || {}), [col.key]: val };
      });
      next[startRowIndex + r] = updated;
    });
    setRows(next);
    // Salva sequencial (uma req por produto) - simples e nao estoura o limite.
    for (const [id, fields] of Object.entries(changes)) {
      await saveFields(id, fields);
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
    <div className="rounded-lg border border-slate-200 bg-white">
      <p className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
        Edite a célula e saia (ou Enter) para salvar. <strong>Colar do Excel</strong>: copie um bloco de células e cole numa célula — preenche a partir dela (direita/baixo) e salva cada produto.
      </p>
      <div className="overflow-auto">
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
          {rows.map((row, rowIndex) => (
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
                    onPaste={(e) => handlePaste(e, rowIndex, c.key)}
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
    </div>
  );
}
