"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { shortDate } from "@/lib/utils";

type HistoryUser = { name: string | null; email: string } | null;

type ImportBatchRow = {
  id: string;
  source: string;
  totalRows: number;
  imported: number;
  failed: number;
  prohibited: number;
  detail: string | null;
  createdAt: string;
  user: HistoryUser;
};

type ExportRecordRow = {
  id: string;
  productCount: number;
  fileName: string;
  filePath: string | null;
  createdAt: string;
  user: HistoryUser;
};

type DetailRow = {
  ok?: boolean;
  rowIndex?: number;
  sku?: string;
  name?: string;
  prohibited?: boolean;
  candidates?: number;
  score?: number | null;
  error?: string;
  skippedMlLookup?: boolean;
};

const SOURCE_LABELS: Record<string, string> = {
  paste: "Colado",
  csv: "CSV",
  drag: "Arrastado",
  bulk: "Em lote"
};

function userLabel(user: HistoryUser) {
  if (!user) return "-";
  return user.name || user.email;
}

export function ProjectHistory({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<"imports" | "exports">("imports");
  const [imports, setImports] = useState<ImportBatchRow[]>([]);
  const [exports, setExports] = useState<ExportRecordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/projects/${projectId}/history`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao carregar historico.");
        if (!active) return;
        setImports(data.imports ?? []);
        setExports(data.exports ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Falha ao carregar historico.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  return (
    <div className="grid gap-4">
      <div
        className="flex gap-1 rounded-full border p-1 text-sm font-medium sm:w-fit"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <button
          onClick={() => setTab("imports")}
          className={`flex items-center gap-2 rounded-full px-4 py-2 transition ${
            tab === "imports" ? "text-[color:var(--accent-ink)]" : "hover:bg-[color:var(--line)]"
          }`}
          style={tab === "imports" ? { background: "var(--neon)" } : { color: "var(--muted)" }}
        >
          <Upload size={15} /> Importacoes ({imports.length})
        </button>
        <button
          onClick={() => setTab("exports")}
          className={`flex items-center gap-2 rounded-full px-4 py-2 transition ${
            tab === "exports" ? "text-[color:var(--accent-ink)]" : "hover:bg-[color:var(--line)]"
          }`}
          style={tab === "exports" ? { background: "var(--neon)" } : { color: "var(--muted)" }}
        >
          <Download size={15} /> Exportacoes ({exports.length})
        </button>
      </div>

      {loading && (
        <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
          Carregando...
        </Panel>
      )}
      {error && (
        <Panel variant="flat" className="p-6 text-center text-sm font-medium" style={{ color: "var(--danger)" }}>
          {error}
        </Panel>
      )}

      {!loading && !error && tab === "imports" && <ImportsTable rows={imports} />}
      {!loading && !error && tab === "exports" && <ExportsTable projectId={projectId} rows={exports} />}
    </div>
  );
}

function ImportsTable({ rows }: { rows: ImportBatchRow[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
        Nenhuma importacao registrada neste projeto.
      </Panel>
    );
  }

  return (
    <Panel variant="flat" className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              <th className="w-8 px-3 py-2"></th>
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Usuario</th>
              <th className="px-3 py-2">Origem</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2 text-right">Importados</th>
              <th className="px-3 py-2 text-right">Falhas</th>
              <th className="px-3 py-2 text-right">Proibidos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--line)]">
            {rows.map((row) => {
              const isOpen = expanded === row.id;
              return (
                <FragmentRow
                  key={row.id}
                  row={row}
                  isOpen={isOpen}
                  onToggle={() => setExpanded(isOpen ? null : row.id)}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function FragmentRow({ row, isOpen, onToggle }: { row: ImportBatchRow; isOpen: boolean; onToggle: () => void }) {
  let detail: DetailRow[] = [];
  if (row.detail) {
    try {
      const parsed = JSON.parse(row.detail);
      if (Array.isArray(parsed)) detail = parsed;
    } catch {
      detail = [];
    }
  }
  const hasDetail = detail.length > 0;

  return (
    <>
      <tr
        className={hasDetail ? "cursor-pointer hover:bg-[color:var(--line)]" : ""}
        onClick={hasDetail ? onToggle : undefined}
      >
        <td className="px-3 py-2" style={{ color: "var(--muted)" }}>
          {hasDetail ? isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} /> : null}
        </td>
        <td className="whitespace-nowrap px-3 py-2 tabular-nums" style={{ color: "var(--ink)" }}>{shortDate(row.createdAt)}</td>
        <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{userLabel(row.user)}</td>
        <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{SOURCE_LABELS[row.source] ?? row.source}</td>
        <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{row.totalRows}</td>
        <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ok)" }}>{row.imported}</td>
        <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: row.failed ? "var(--danger)" : "var(--muted)" }}>{row.failed}</td>
        <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: row.prohibited ? "var(--danger)" : "var(--muted)" }}>{row.prohibited}</td>
      </tr>
      {isOpen && hasDetail && (
        <tr>
          <td colSpan={8} className="px-3 py-3" style={{ background: "var(--bg)" }}>
            <div className="max-h-72 overflow-auto rounded-card border" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <table className="w-full text-xs">
                <thead className="sticky top-0 border-b text-left uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
                  <tr>
                    <th className="px-3 py-1.5">Linha</th>
                    <th className="px-3 py-1.5">SKU</th>
                    <th className="px-3 py-1.5">Nome</th>
                    <th className="px-3 py-1.5">Status</th>
                    <th className="px-3 py-1.5 text-right">Candidatos</th>
                    <th className="px-3 py-1.5 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {detail.map((item, index) => (
                    <tr key={index}>
                      <td className="px-3 py-1.5 tabular-nums" style={{ color: "var(--muted)" }}>{item.rowIndex ?? "-"}</td>
                      <td className="px-3 py-1.5" style={{ color: "var(--ink)" }}><code className="font-mono">{item.sku || "-"}</code></td>
                      <td className="max-w-xs truncate px-3 py-1.5" style={{ color: "var(--ink)" }}>{item.name || "-"}</td>
                      <td className="px-3 py-1.5">{detailStatus(item)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: "var(--muted)" }}>{item.candidates ?? "-"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: "var(--muted)" }}>{item.score ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function detailStatus(item: DetailRow) {
  if (item.prohibited) return <Chip tone="danger">Proibido</Chip>;
  if (item.ok === false)
    return (
      <span title={item.error}>
        <Chip tone="danger">Falha</Chip>
      </span>
    );
  if (item.skippedMlLookup) return <Chip tone="muted">Variacao</Chip>;
  return <Chip tone="ok">OK</Chip>;
}

function ExportsTable({ projectId, rows }: { projectId: string; rows: ExportRecordRow[] }) {
  if (rows.length === 0) {
    return (
      <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
        Nenhuma exportacao registrada neste projeto.
      </Panel>
    );
  }

  return (
    <Panel variant="flat" className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Usuario</th>
              <th className="px-3 py-2">Arquivo</th>
              <th className="px-3 py-2 text-right">Produtos</th>
              <th className="px-3 py-2 text-right">Acao</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--line)]">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-[color:var(--line)]">
                <td className="whitespace-nowrap px-3 py-2 tabular-nums" style={{ color: "var(--ink)" }}>{shortDate(row.createdAt)}</td>
                <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{userLabel(row.user)}</td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1.5" style={{ color: "var(--ink)" }}>
                    <FileSpreadsheet size={14} style={{ color: "var(--muted)" }} />
                    <span className="max-w-xs truncate">{row.fileName}</span>
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{row.productCount}</td>
                <td className="px-3 py-2 text-right">
                  {row.filePath ? (
                    <a
                      href={`/api/projects/${projectId}/history/export/${row.id}`}
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
                      style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                    >
                      <Download size={13} /> Baixar
                    </a>
                  ) : (
                    <span className="text-xs" style={{ color: "var(--muted)" }}>indisponivel</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
