"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, ClipboardPaste, FileSpreadsheet, Link as LinkIcon, Loader2, Send, Upload } from "lucide-react";
import { scorePercent } from "@/components/Badges";
import { REQUIRED_SPREADSHEET_COLUMNS, normalizeHeader } from "@/lib/spreadsheet";
import { expandVariationGrids } from "@/lib/variation-grid";
import { VariationBuilder } from "@/components/VariationBuilder";
import { Button, Card, Textarea } from "@/components/ui";

type ImportResult = {
  ok: boolean;
  total?: number;
  imported?: number;
  failed?: number;
  missingColumns?: string[];
  results?: Array<Record<string, any>>;
  error?: string;
};

type LiveRowStatus = "pending" | "processing" | "ok" | "skipped" | "error" | "prohibited";

type LiveRow = {
  rowNumber: number;
  name: string;
  sku: string;
  status: LiveRowStatus;
  warning?: string;
  linkDetected?: boolean;
  linkInfo?: string;
  skippedMlLookup?: boolean;
  candidates?: number;
  score?: number;
  error?: string;
};

export function SpreadsheetImportForm() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [liveRows, setLiveRows] = useState<LiveRow[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState({ done: 0, ok: 0, failed: 0, total: 0 });
  const [dragActive, setDragActive] = useState(false);
  const [importSource, setImportSource] = useState("paste");

  const parsed = useMemo(() => parsePastedTable(text), [text]);
  // Linhas de variacao em formato de grade ("Cor:Preto;Tamanho:P,M,G") sao
  // expandidas em uma linha por combinacao antes da importacao.
  const expandedRows = useMemo(() => expandVariationGrids(parsed.rows), [parsed.rows]);
  const missingColumns = parsed.headers.length ? validateHeaders(parsed.headers) : [];
  const visibleLiveRows = liveRows.filter((row) => row.status !== "skipped");

  async function submit() {
    setLoading(true);
    setResult(null);
    const rowsWithRelations = attachParentSkus(expandedRows);

    // Abre o registro de importacao do projeto (log com contagens e detalhe).
    let batchId: string | null = null;
    try {
      const batchResponse = await fetch("/api/import-batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: importSource, totalRows: rowsWithRelations.length })
      });
      const batchData = await batchResponse.json().catch(() => ({}));
      if (batchResponse.ok && batchData.ok) batchId = batchData.batchId;
    } catch {
      // sem lote: a importacao segue mesmo assim
    }
    const queue: LiveRow[] = rowsWithRelations.map((row, index) => {
      const sku = String(row["Código SKU"] ?? row.Codigo ?? "").trim();
      const parentSku = String(row.CodigoPai ?? "").trim();
      // Alerta apenas quando os SKUs nao compartilham prefixo nenhum
      // (ex.: "OT27076 C2" sob o pai "OT27076 C1" e padrao valido do cliente).
      const warning =
        row.RelationType === "variation" && sku && parentSku && commonPrefixLength(sku, parentSku) < Math.min(4, parentSku.length)
          ? `SKU nao parece da familia do pai (${parentSku}) - variacao no lugar certo?`
          : undefined;
      return {
        rowNumber: index + 2,
        name: String(row["Nome do Produto"] ?? row.Nome ?? "").trim(),
        sku,
        status: "pending" as LiveRowStatus,
        warning
      };
    });
    setLiveRows(queue);
    setProgress({ done: 0, ok: 0, failed: 0, total: queue.length });

    const results: Array<Record<string, any>> = [];
    let okCount = 0;
    let failedCount = 0;

    for (let index = 0; index < rowsWithRelations.length; index++) {
      setActiveIndex(index);
      setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? { ...item, status: "processing", error: undefined } : item));

      const row = rowsWithRelations[index];
      try {
        const response = await fetch("/api/curation/products/process", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ row: { ...row, LinhaPlanilha: index + 2 } })
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "Falha no processamento");
        }
        okCount++;
        results.push({
          ok: true,
          rowIndex: index + 2,
          sku: queue[index].sku,
          name: queue[index].name,
          prohibited: Boolean(data.prohibited),
          linkDetected: Boolean(data.linkDetected),
          linkInfo: formatLinkInfo(data.linkParse),
          skippedMlLookup: Boolean(data.skippedMlLookup),
          candidates: data.candidates ?? 0,
          score: data.score ?? null
        });
        setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? { ...item, status: data.prohibited ? "prohibited" : data.skippedMlLookup ? "skipped" : "ok", error: data.prohibited ? data.prohibitedReason : undefined, linkDetected: Boolean(data.linkDetected), linkInfo: formatLinkInfo(data.linkParse), skippedMlLookup: Boolean(data.skippedMlLookup), candidates: data.candidates ?? 0, score: data.score ?? undefined } : item));
      } catch (error) {
        failedCount++;
        const message = error instanceof Error ? error.message : "Erro desconhecido";
        results.push({
          ok: false,
          rowIndex: index + 2,
          sku: queue[index].sku,
          name: queue[index].name,
          error: message
        });
        setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? { ...item, status: "error", error: message } : item));
      }

      setProgress({ done: index + 1, ok: okCount, failed: failedCount, total: queue.length });
    }

    setActiveIndex(null);
    setResult({
      ok: true,
      total: queue.length,
      imported: okCount,
      failed: failedCount,
      results
    });
    setLoading(false);

    // Fecha o registro de importacao com o resultado.
    if (batchId) {
      fetch(`/api/import-batches/${batchId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imported: okCount,
          failed: failedCount,
          prohibited: results.filter((item) => item.prohibited).length,
          detail: results
        })
      }).catch(() => {});
    }
  }

  async function pasteFromClipboard() {
    const value = await navigator.clipboard.readText();
    setText(value);
    setLiveRows([]);
    setProgress({ done: 0, ok: 0, failed: 0, total: 0 });
  }

  async function loadFile(file?: File) {
    if (!file) return;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      setResult({ ok: false, error: "Arquivo Excel nao e suportado: exporte/salve como CSV e tente de novo (ou copie e cole as celulas)." });
      return;
    }
    const value = await file.text();
    setText(value);
    setResult(null);
    setLiveRows([]);
    setProgress({ done: 0, ok: 0, failed: 0, total: 0 });
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragActive(false);
    setImportSource("drag");
    loadFile(event.dataTransfer.files?.[0]);
  }

  return (
    <div
      className="grid gap-6"
      onDragOver={(event) => {
        event.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragActive(false);
      }}
      onDrop={onDrop}
    >
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50">
          <div className="rounded-xl border-2 border-dashed border-white bg-slate-900/80 px-10 py-8 text-center text-white">
            <Upload className="mx-auto mb-2" size={28} />
            <p className="text-lg font-semibold">Solte a planilha aqui</p>
            <p className="mt-1 text-sm text-slate-300">CSV ou texto separado por tabulacao</p>
          </div>
        </div>
      )}
      <VariationBuilder
        text={text}
        onAppend={(lines) => {
          setText((current) => current + lines);
          setResult(null);
          setLiveRows([]);
          setProgress({ done: 0, ok: 0, failed: 0, total: 0 });
        }}
      />
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h2 className="text-base font-semibold">Colar planilha</h2>
            <p className="mt-1 text-sm text-slate-600">
              Copie do Google Sheets incluindo a linha de cabecalho e cole aqui — ou arraste o arquivo CSV para esta pagina.
              Variacoes aceitam grade no nome (ex.: <code className="rounded bg-slate-100 px-1">Cor:Preto;Tamanho:P,M,G,GG</code> expande uma linha por tamanho).
            </p>
          </div>
          <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 text-sm font-medium hover:bg-slate-50">
            <Upload size={16} /> Enviar CSV
            <input
              className="hidden"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(event) => {
                setImportSource("csv");
                loadFile(event.target.files?.[0]);
              }}
            />
          </label>
          <Button variant="secondary" onClick={pasteFromClipboard}><ClipboardPaste size={16} /> Colar</Button>
        </div>
        <Textarea
          className="min-h-[320px] w-full resize-y font-mono text-sm"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={REQUIRED_SPREADSHEET_COLUMNS.join("\t")}
        />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={submit} disabled={!expandedRows.length || Boolean(missingColumns.length) || loading}>
            <Send size={16} /> {loading ? "Importando..." : `Importar ${expandedRows.length || 0} linhas`}
          </Button>
          <span className="text-sm text-slate-600">
            {parsed.headers.length ? `${parsed.headers.length} colunas detectadas` : "Nenhuma planilha colada"}
            {expandedRows.length > parsed.rows.length && (
              <span className="ml-1 font-medium text-blue-700">
                · grade expandida: {parsed.rows.length} linhas viram {expandedRows.length}
              </span>
            )}
          </span>
          {result?.ok && <Link className="text-sm font-medium text-blue-700 hover:underline" href="/products">Ver produtos importados</Link>}
        </div>
        {missingColumns.length > 0 && (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Colunas obrigatorias ausentes:</p>
            <p className="mt-1">{missingColumns.join(", ")}</p>
          </div>
        )}
      </Card>

      {progress.total > 0 && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="mr-auto text-base font-semibold">Andamento da importacao</h2>
            <ProgressPill label="Concluidos" value={`${progress.done}/${progress.total}`} />
            <ProgressPill label="OK" value={progress.ok} tone="success" />
            <ProgressPill label="Falhas" value={progress.failed} tone={progress.failed ? "danger" : "neutral"} />
            <ProgressPill label="Restantes" value={Math.max(progress.total - progress.done, 0)} />
          </div>
          {activeIndex !== null && liveRows[activeIndex] && (
            <div className="mb-3 rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-950">
              <span className="font-semibold">Processando agora:</span> linha {liveRows[activeIndex].rowNumber} · {liveRows[activeIndex].name || "-"} · SKU {liveRows[activeIndex].sku || "-"}
            </div>
          )}
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-slate-900 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
        </Card>
      )}

      {visibleLiveRows.length > 0 && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileSpreadsheet size={18} />
            <h2 className="mr-auto text-base font-semibold">Produtos pesquisados no Mercado Livre</h2>
            {result?.ok && <Link className="text-sm font-medium text-blue-700 hover:underline" href="/products">Ver produtos importados</Link>}
          </div>
          {result && (
            <p className="mb-3 text-sm text-slate-700">
              Total: {result.total} · Importados: {result.imported} · Falhas: {result.failed} · Variações ocultas: {liveRows.filter((row) => row.status === "skipped").length}
              {liveRows.some((row) => row.status === "prohibited") && (
                <span className="ml-1 font-bold text-red-700">· Proibidos em marketplace: {liveRows.filter((row) => row.status === "prohibited").length} (veja o destaque no dashboard)</span>
              )}
            </p>
          )}
          <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
		            <table className="w-full min-w-[900px] text-left text-sm">
	              <thead className="bg-slate-100 text-xs uppercase text-slate-500">
	                <tr><th className="px-3 py-2">Linha</th><th className="px-3 py-2">Produto</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Link ML</th><th className="px-3 py-2">Candidatos</th><th className="px-3 py-2">Score</th><th className="px-3 py-2">Erro</th></tr>
	              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLiveRows.map((item, index) => (
                  <tr key={`${item.rowNumber}-${index}`}>
                    <td className="px-3 py-2">{item.rowNumber}</td>
                    <td className="px-3 py-2">{item.name || "-"}</td>
                    <td className="px-3 py-2">{item.sku || "-"}</td>
	                    <td className="px-3 py-2"><LiveStatusPill status={item.status} /></td>
	                    <td className="px-3 py-2"><LinkPill detected={Boolean(item.linkDetected)} info={item.linkInfo} /></td>
	                    <td className="px-3 py-2">{item.candidates ?? "-"}</td>
	                    <td className="px-3 py-2">{formatScorePercent(item.score)}</td>
                    <td className="px-3 py-2">
                      {item.error ? (
                        <span className="text-red-700">{item.error}</span>
                      ) : item.warning ? (
                        <span className="text-amber-700">{item.warning}</span>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function commonPrefixLength(a: string, b: string) {
  let index = 0;
  while (index < a.length && index < b.length && a[index].toLowerCase() === b[index].toLowerCase()) index++;
  return index;
}

function parsePastedTable(value: string) {
  const lines = value.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return { headers: [] as string[], rows: [] as Record<string, string>[] };
  const delimiter = detectDelimiter(lines[0]);
  const headers = splitLine(lines[0], delimiter).map((header) => header.trim());
  const rows = lines.slice(1).map((line) => {
    const values = splitLine(line, delimiter);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
  }).filter((row) => Object.values(row).some((cell) => String(cell).trim()));
  return { headers, rows };
}

function attachParentSkus(rows: Record<string, string>[]): Record<string, string>[] {
  let currentParentSku = "";
  return rows.map((row) => {
    const relationType = normalizeRelationType(row["Tipo de Produto"] ?? row.TipoProduto ?? "");
    const sku = String(row["Código SKU"] ?? row.Codigo ?? row.SKU ?? "").trim();
    const next: Record<string, string> = { ...row, RelationType: relationType };

    if (relationType === "parent" || relationType === "simple") {
      currentParentSku = sku;
      return { ...next, CodigoPai: row.CodigoPai || "" };
    }

    if (relationType === "variation") {
      return { ...next, CodigoPai: row.CodigoPai || currentParentSku };
    }

    return next;
  });
}

function normalizeRelationType(value: unknown) {
  const text = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (text === "produto principal" || text === "parent") return "parent";
  if (text === "variacao" || text === "variation") return "variation";
  if (text === "produto simples" || text === "simple") return "simple";
  return text || "desconhecido";
}

function splitLine(line: string, delimiter: string) {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function detectDelimiter(header: string) {
  if (header.includes("\t")) return "\t";
  const semicolons = (header.match(/;/g) || []).length;
  const commas = (header.match(/,/g) || []).length;
  return semicolons >= commas ? ";" : ",";
}

function validateHeaders(headers: string[]) {
  const normalizedHeaders = new Set(headers.map(normalizeHeader));
  return REQUIRED_SPREADSHEET_COLUMNS.filter((column) => !normalizedHeaders.has(normalizeHeader(column)));
}

function formatLinkInfo(linkParse: any) {
  if (!linkParse || typeof linkParse !== "object") return "";
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}

function formatScorePercent(score: unknown) {
  if (score === null || score === undefined || score === "") return "-";
  const numeric = Number(score);
  if (!Number.isFinite(numeric)) return "-";
  return `${scorePercent(numeric)}%`;
}

function ProgressPill({ label, value, tone = "neutral" }: { label: string; value: React.ReactNode; tone?: "neutral" | "success" | "danger" }) {
  const toneClass = tone === "success" ? "bg-emerald-50 text-emerald-800" : tone === "danger" ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-700";
  return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${toneClass}`}><span className="text-slate-500">{label}</span>{value}</span>;
}

function StatusPill({ ok }: { ok: boolean }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><CheckCircle2 size={13} /> OK</span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800"><AlertCircle size={13} /> Erro</span>
  );
}

function LiveStatusPill({ status }: { status: LiveRowStatus }) {
  if (status === "processing") return <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800"><Loader2 size={13} className="animate-spin" /> Processando</span>;
  if (status === "prohibited") return <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white"><AlertCircle size={13} /> Proibido</span>;
  if (status === "ok") return <StatusPill ok />;
  if (status === "skipped") return <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">Variação</span>;
  if (status === "error") return <StatusPill ok={false} />;
  return <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">Em fila</span>;
}

function LinkPill({ detected, info }: { detected: boolean; info?: string }) {
  if (!detected) return <span className="text-slate-400">-</span>;
  return <span className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><LinkIcon size={13} /><span className="truncate">{info || "Detectado"}</span></span>;
}
