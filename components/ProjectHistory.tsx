"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Card } from "@/components/ui";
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
      <div className="flex gap-1 rounded-[10px] border border-slate-200 bg-white p-1 text-sm font-medium shadow-card sm:w-fit">
        <button
          onClick={() => setTab("imports")}
          className={`flex items-center gap-2 rounded-[8px] px-4 py-2 transition ${
            tab === "imports" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Upload size={15} /> Importacoes ({imports.length})
        </button>
        <button
          onClick={() => setTab("exports")}
          className={`flex items-center gap-2 rounded-[8px] px-4 py-2 transition ${
            tab === "exports" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Download size={15} /> Exportacoes ({exports.length})
        </button>
      </div>

      {loading && <Card className="p-8 text-center text-sm text-slate-500">Carregando...</Card>}
      {error && <Card className="p-6 text-center text-sm font-medium text-red-600">{error}</Card>}

      {!loading && !error && tab === "imports" && <ImportsTable rows={imports} />}
      {!loading && !error && tab === "exports" && <ExportsTable projectId={projectId} rows={exports} />}
    </div>
  );
}

function ImportsTable({ rows }: { rows: ImportBatchRow[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (rows.length === 0) {
    return <Card className="p-8 text-center text-sm text-slate-500">Nenhuma importacao registrada neste projeto.</Card>;
  }

  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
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
        <tbody className="divide-y divide-slate-100">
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
    </Card>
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
      <tr className={hasDetail ? "cursor-pointer hover:bg-slate-50" : ""} onClick={hasDetail ? onToggle : undefined}>
        <td className="px-3 py-2 text-slate-400">
          {hasDetail ? isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} /> : null}
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-slate-700">{shortDate(row.createdAt)}</td>
        <td className="px-3 py-2 text-slate-700">{userLabel(row.user)}</td>
        <td className="px-3 py-2 text-slate-700">{SOURCE_LABELS[row.source] ?? row.source}</td>
        <td className="px-3 py-2 text-right font-semibold">{row.totalRows}</td>
        <td className="px-3 py-2 text-right font-semibold text-emerald-700">{row.imported}</td>
        <td className={`px-3 py-2 text-right font-semibold ${row.failed ? "text-red-600" : "text-slate-400"}`}>{row.failed}</td>
        <td className={`px-3 py-2 text-right font-semibold ${row.prohibited ? "text-red-700" : "text-slate-400"}`}>{row.prohibited}</td>
      </tr>
      {isOpen && hasDetail && (
        <tr>
          <td colSpan={8} className="bg-slate-50 px-3 py-3">
            <div className="max-h-72 overflow-auto rounded-[10px] border border-slate-200 bg-white">
              <table className="w-full text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-left uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-1.5">Linha</th>
                    <th className="px-3 py-1.5">SKU</th>
                    <th className="px-3 py-1.5">Nome</th>
                    <th className="px-3 py-1.5">Status</th>
                    <th className="px-3 py-1.5 text-right">Candidatos</th>
                    <th className="px-3 py-1.5 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.map((item, index) => (
                    <tr key={index}>
                      <td className="px-3 py-1.5 text-slate-500">{item.rowIndex ?? "-"}</td>
                      <td className="px-3 py-1.5 text-slate-700">{item.sku || "-"}</td>
                      <td className="max-w-xs truncate px-3 py-1.5 text-slate-700">{item.name || "-"}</td>
                      <td className="px-3 py-1.5">{detailStatus(item)}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600">{item.candidates ?? "-"}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600">{item.score ?? "-"}</td>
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
  if (item.prohibited) return <span className="font-semibold text-red-700">Proibido</span>;
  if (item.ok === false) return <span className="font-semibold text-red-600" title={item.error}>Falha</span>;
  if (item.skippedMlLookup) return <span className="text-slate-500">Variacao</span>;
  return <span className="font-semibold text-emerald-700">OK</span>;
}

function ExportsTable({ projectId, rows }: { projectId: string; rows: ExportRecordRow[] }) {
  if (rows.length === 0) {
    return <Card className="p-8 text-center text-sm text-slate-500">Nenhuma exportacao registrada neste projeto.</Card>;
  }

  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="px-3 py-2">Data</th>
            <th className="px-3 py-2">Usuario</th>
            <th className="px-3 py-2">Arquivo</th>
            <th className="px-3 py-2 text-right">Produtos</th>
            <th className="px-3 py-2 text-right">Acao</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-slate-50">
              <td className="whitespace-nowrap px-3 py-2 text-slate-700">{shortDate(row.createdAt)}</td>
              <td className="px-3 py-2 text-slate-700">{userLabel(row.user)}</td>
              <td className="px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <FileSpreadsheet size={14} className="text-slate-400" />
                  <span className="max-w-xs truncate">{row.fileName}</span>
                </span>
              </td>
              <td className="px-3 py-2 text-right font-semibold">{row.productCount}</td>
              <td className="px-3 py-2 text-right">
                {row.filePath ? (
                  <a
                    href={`/api/projects/${projectId}/history/export/${row.id}`}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Download size={13} /> Baixar
                  </a>
                ) : (
                  <span className="text-xs text-slate-400">indisponivel</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
