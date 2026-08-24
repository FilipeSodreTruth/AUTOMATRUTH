"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, ScanBarcode } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Textarea } from "@/components/ui";
import { shortDate } from "@/lib/utils";

const LOW_STOCK_THRESHOLD = 50;

// Quantos projetos aparecem antes do "ver mais". A lista vem ordenada por
// quantidade, entao os 5 primeiros ja sao os que mais consomem o pool.
const PROJETOS_VISIVEIS = 5;

export type BarcodeAssignedRow = {
  id: string;
  code: string;
  projectId: string | null;
  projectName: string | null;
  productSku: string | null;
  userEmail: string | null;
  assignedAt: string;
};

type ProjectGroup = {
  key: string;
  projectId: string | null;
  projectName: string;
  rows: BarcodeAssignedRow[];
};

export function groupByProject(rows: BarcodeAssignedRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const row of rows) {
    // Retirada externa (sem projectId): agrupa pelo nome digitado no form,
    // senao toda retirada externa cairia junta em "sem-projeto" e esconderia
    // qual projeto externo foi cada uma. `key` fica gravado no grupo pra quem
    // renderiza nunca precisar re-derivar (e arriscar divergir) essa mesma logica.
    const key = row.projectId ?? row.projectName ?? "sem-projeto";
    if (!map.has(key)) {
      map.set(key, { key, projectId: row.projectId, projectName: row.projectName || "(sem projeto)", rows: [] });
    }
    map.get(key)!.rows.push(row);
  }
  return Array.from(map.values()).sort((a, b) => b.rows.length - a.rows.length);
}

export function BarcodePoolPanel({
  availableCount,
  assignedRows
}: {
  availableCount: number;
  assignedRows: BarcodeAssignedRow[];
}) {
  const router = useRouter();
  const [codes, setCodes] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number; invalid: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);

  async function importCodes() {
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/admin/barcodes/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ codes })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      setResult({ imported: data.imported, skipped: data.skipped, invalid: data.invalid });
      setCodes("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao importar.");
    } finally {
      setImporting(false);
    }
  }

  const groups = groupByProject(assignedRows);
  const visiveis = verTodos ? groups : groups.slice(0, PROJETOS_VISIVEIS);
  const ocultos = groups.length - visiveis.length;

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ScanBarcode size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Códigos de barra internos</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Pool de EAN comprados pela empresa, usado quando o produto não tem GTIN de fábrica.
      </p>

      <p
        className="mb-4 text-sm font-semibold"
        style={{ color: availableCount < LOW_STOCK_THRESHOLD ? "var(--warn)" : "var(--ink)" }}
      >
        {availableCount} disponíveis / {assignedRows.length} atribuídos
        {availableCount < LOW_STOCK_THRESHOLD ? " — estoque baixo, considere comprar mais" : ""}
      </p>

      <div className="mb-5">
        <Textarea
          className="min-h-28"
          placeholder="Um código por linha"
          value={codes}
          onChange={(e) => setCodes(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button onClick={importCodes} disabled={importing || !codes.trim()}>
            {importing ? <Loader2 size={16} className="animate-spin" /> : null}
            {importing ? "Importando..." : "Importar códigos"}
          </Button>
          {result && (
            <span className="text-sm" style={{ color: "var(--muted)" }}>
              {result.imported} importados, {result.skipped} já existiam, {result.invalid} inválidos
            </span>
          )}
        </div>
        {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      </div>

      {groups.length === 0 ? (
        <p className="rounded-card px-3 py-6 text-center text-sm" style={{ background: "var(--bg)", color: "var(--muted)" }}>
          Nenhum código atribuído ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-card border" style={{ borderColor: "var(--line)" }}>
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th className="px-3 py-2">Projeto</th>
                <th className="px-3 py-2">Códigos usados</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
              {visiveis.map((group) => {
                const expanded = expandedKey === group.key;
                return (
                  <Fragment key={group.key}>
                    <tr
                      className="cursor-pointer border-t"
                      style={{ borderColor: "var(--line)" }}
                      onClick={() => setExpandedKey(expanded ? null : group.key)}
                    >
                      <td className="px-3 py-2" style={{ color: "var(--ink)" }}>
                        <span className="inline-flex items-center gap-1">
                          <ChevronDown size={14} className={expanded ? "rotate-180 transition-transform" : "transition-transform"} />
                          {group.projectName}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold" style={{ color: "var(--ink)" }}>{group.rows.length}</td>
                    </tr>
                    {expanded && group.rows.map((row) => (
                      <tr key={row.id} style={{ background: "var(--bg)" }}>
                        <td className="px-3 py-2 pl-9 text-xs" style={{ color: "var(--muted)" }} colSpan={2}>
                          <code className="font-mono">{row.code}</code> · SKU {row.productSku || "-"} · {row.userEmail || "-"} · {row.assignedAt ? shortDate(row.assignedAt) : "-"}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {(ocultos > 0 || verTodos) && (
            <button
              type="button"
              className="w-full border-t px-3 py-2 text-xs font-semibold"
              style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--muted)" }}
              onClick={() => setVerTodos(!verTodos)}
            >
              {verTodos ? "Ver menos" : `Ver mais ${ocultos} projeto${ocultos > 1 ? "s" : ""}`}
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}
