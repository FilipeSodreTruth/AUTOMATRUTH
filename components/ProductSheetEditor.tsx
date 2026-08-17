"use client";

import Link from "next/link";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { productStatusTone } from "@/lib/hud";
import { productStatusLabel } from "@/lib/utils";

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
};

// Campos editaveis que vao pro POST /api/products/[id]/sheet-data (parcial).
// O "title" e tratado a parte (endpoint /title). "all" no paste = essas 12 colunas.
const EDITABLE: Array<{ key: keyof SheetRow; label: string; w: string }> = [
  { key: "sku", label: "SKU", w: "w-32" },
  { key: "gtin", label: "GTIN", w: "w-40" },
  { key: "brand", label: "Marca", w: "w-36" },
  { key: "ncm", label: "NCM", w: "w-28" },
  { key: "price", label: "Preço", w: "w-24" },
  { key: "stock", label: "Estoque", w: "w-20" },
  { key: "cost", label: "Custo", w: "w-24" },
  { key: "pesoLiquido", label: "Peso líquido", w: "w-24" },
  { key: "pesoBruto", label: "Peso bruto", w: "w-24" },
  { key: "largura", label: "Largura", w: "w-20" },
  { key: "altura", label: "Altura", w: "w-20" },
  { key: "profundidade", label: "Profundidade", w: "w-24" }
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

  // Colar do Excel a partir de uma celula das 12 editaveis (direita/baixo) -> salva por produto.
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
    if (st === "saving") return <span className="text-xs" style={{ color: "var(--muted)" }}>salvando…</span>;
    if (st === "saved") return <span className="text-xs font-semibold" style={{ color: "var(--ok)" }}>✓ salvo</span>;
    if (st === "error") return <span className="text-xs font-semibold" style={{ color: "var(--danger)" }} title={rowError[id]}>erro</span>;
    return null;
  }

  const cellBorder = "border-[color:var(--line)]";
  const cellInput =
    `w-full rounded-sm border ${cellBorder} px-2 py-1 text-sm focus:border-[color:var(--neon)] focus:ring-1 focus:ring-[color:var(--neon)] focus:outline-none`;

  return (
    <Panel variant="flat">
      <p className="border-b px-3 py-2 text-xs" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        📝 <strong>Planilha editável</strong> — clique numa célula, edite e tecle <strong>Enter</strong> (ou clique fora) para salvar no produto. Dá pra <strong>colar do Excel</strong> (bloco) numa célula.
      </p>
      <div className="overflow-auto">
        <table className="w-full min-w-[1800px] border-collapse text-left text-sm">
          <thead className="text-xs font-semibold uppercase" style={{ background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              <th className={`border ${cellBorder} px-3 py-2`}>Título do produto</th>
              {EDITABLE.map((c) => <th key={c.key} className={`border ${cellBorder} px-3 py-2`}>{c.label}</th>)}
              <th className={`border ${cellBorder} px-3 py-2`}>Status</th>
              <th className={`border ${cellBorder} px-3 py-2`}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={row.id} className="hover:bg-[color:var(--line)]">
                {/* Titulo: editavel (salva no titleSeo da IA, ou no nome se nao houver) + abrir produto */}
                <td className={`border ${cellBorder} px-1.5 py-1`}>
                  <div className="flex items-center gap-1">
                    <input
                      value={row.title}
                      onChange={(e) => setCell(row.id, "title", e.target.value)}
                      onBlur={() => commitTitle(row.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      style={{ background: "var(--panel)", color: "var(--ink)" }}
                      className={`${cellInput} min-w-[260px] flex-1`}
                    />
                    <Link
                      href={`/products/${row.id}`}
                      title="Abrir produto"
                      className="shrink-0 rounded p-1 hover:bg-[color:var(--line)]"
                      style={{ color: "var(--muted)" }}
                    >
                      <ExternalLink size={14} />
                    </Link>
                  </div>
                </td>
                {EDITABLE.map((c) => (
                  <td key={c.key} className={`border ${cellBorder} px-1.5 py-1`}>
                    <input
                      value={row[c.key]}
                      onChange={(e) => setCell(row.id, c.key, e.target.value)}
                      onBlur={() => commit(row.id, c.key)}
                      onPaste={(e) => handlePaste(e, rowIndex, c.key)}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                      inputMode={
                        ["price", "stock", "gtin", "cost", "pesoLiquido", "pesoBruto", "largura", "altura", "profundidade"].includes(c.key)
                          ? "numeric"
                          : undefined
                      }
                      style={{ background: "var(--panel)", color: "var(--ink)" }}
                      className={`${cellInput} ${c.w}`}
                    />
                  </td>
                ))}
                <td className={`border ${cellBorder} px-3 py-1`} style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>
                  <Chip tone={productStatusTone(row.status)}>{productStatusLabel(row.status)}</Chip>
                </td>
                <td className={`border ${cellBorder} px-3 py-1`} style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>{statusCell(row.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="px-4 py-6 text-sm" style={{ color: "var(--muted)" }}>Nenhum produto neste filtro.</p>}
    </Panel>
  );
}
