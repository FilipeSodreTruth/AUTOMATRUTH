"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Link as LinkIcon, Loader2, Send, Upload } from "lucide-react";
import { scorePercent } from "@/components/Badges";
import { normalizeRelationType } from "@/lib/relation-type";
import { expandVariationGrids } from "@/lib/variation-grid";
import { isRowEmpty, mappingHasMatch, parseTableToCanonical, readSavedMapping, writeSavedMapping, type SheetRow } from "@/lib/spreadsheet-grid";
import { SpreadsheetGrid } from "@/components/SpreadsheetGrid";
import { Chip, Panel } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { Button } from "@/components/ui";
import { AiSpreadsheetImport } from "@/components/AiSpreadsheetImport";
import { validateAiSpreadsheetRows, type AiSpreadsheetPreview } from "@/lib/ai-spreadsheet-contract";
import { SHEET_PARENT_SKU_COLUMN } from "@/lib/spreadsheet";

type ImportResult = {
  ok: boolean;
  total?: number;
  imported?: number;
  failed?: number;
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

export function SpreadsheetImportForm({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [gridRows, setGridRows] = useState<SheetRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [liveRows, setLiveRows] = useState<LiveRow[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState({ done: 0, ok: 0, failed: 0, total: 0 });
  const [dragActive, setDragActive] = useState(false);
  const [importSource, setImportSource] = useState("grid");
  const [aiPrepared, setAiPrepared] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const meaningfulRows = useMemo(() => gridRows.filter((row) => !isRowEmpty(row)), [gridRows]);
  // Linhas de variacao em formato de grade ("Cor:Preto;Tamanho:P,M,G") sao
  // expandidas em uma linha por combinacao antes da importacao.
  const expandedRows = useMemo(() => expandVariationGrids(meaningfulRows), [meaningfulRows]);
  const visibleLiveRows = liveRows.filter((row) => row.status !== "skipped");
  const aiIssues = useMemo(() => aiPrepared ? validateAiSpreadsheetRows(expandedRows) : [], [aiPrepared, expandedRows]);
  const aiErrors = aiIssues.filter(issue => issue.severity === "error");

  function changeSource(source: string) { setImportSource(source); setAiPrepared(false); }
  function applyAiPreview(preview: AiSpreadsheetPreview) {
    updateGrid(preview.rows);
    setImportSource("ai");
    setAiPrepared(true);
  }

  function updateGrid(rows: SheetRow[]) {
    setGridRows(rows);
    setResult(null);
    setLiveRows([]);
    setProgress({ done: 0, ok: 0, failed: 0, total: 0 });
  }

  async function submit() {
    if (loading || aiBusy || aiErrors.length || !expandedRows.length) return;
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
          body: JSON.stringify({ projectId, preserveSkus: aiPrepared, ...(aiPrepared ? { numericFormat: "decimal" } : {}), row: { ...row, LinhaPlanilha: index + 2 } })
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
          productReviewId: data.productReviewId ?? null,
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

    // Invalida o Router Cache do Next: sem isso, navegar pro dashboard/produtos
    // depois de importar mostra a versao em cache (sem os produtos novos) ate dar F5.
    router.refresh();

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

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragActive(false);
    if (loading || aiBusy) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      setResult({ ok: false, error: "Arquivo Excel nao e suportado: exporte/salve como CSV e tente de novo (ou copie e cole as celulas)." });
      return;
    }
    file.text().then((value) => {
      const parsed = parseTableToCanonical(value, readSavedMapping(projectId));
      if (parsed.rows.length) {
        // Aprende a ordem se o arquivo veio com cabecalho reconhecido.
        if (parsed.recognizedHeader && mappingHasMatch(parsed.mapping)) writeSavedMapping(parsed.mapping, projectId);
        changeSource("drag");
        updateGrid(parsed.rows);
      }
    });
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
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center" style={{ background: "var(--overlay)" }}>
          <div className="rounded-xl border-2 border-dashed border-[color:var(--sidebar-text)] bg-[color:var(--sidebar-bg)] px-10 py-8 text-center text-[color:var(--sidebar-text)]">
            <Upload className="mx-auto mb-2" size={28} />
            <p className="text-lg font-semibold">Solte a planilha aqui</p>
            <p className="mt-1 text-sm text-[color:var(--sidebar-muted)]">CSV ou texto separado por tabulacao</p>
          </div>
        </div>
      )}

      <Panel variant="flat" className="p-5">
        <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Planilha</h2>
            <a href="/modelos/planilha-exemplo-produtos.csv" download="planilha-exemplo-produtos.csv"
              className="focus-ring inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium"
              style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}>
              <Download size={16} aria-hidden /> Baixar planilha de exemplo
            </a>
          </div>
          <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
            Baixe o modelo, substitua as linhas de exemplo pelos seus produtos e preencha a coluna <strong>Custo</strong>.
            O valor será salvo no cadastro durante a importação. Para variações, informe o <strong>SKU do pai</strong> ao lado do SKU.
          </p>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Cole do Google Sheets (com cabecalho), arraste um CSV ou edite direto na grade abaixo — como uma planilha.
            Variações aceitam grade no nome (ex.: <code className="rounded px-1" style={{ background: "var(--line)", color: "var(--ink)" }}>Cor:Preto;Tamanho:P,M,G,GG</code> expande uma linha por tamanho na hora de importar).
          </p>
        </div>

        <AiSpreadsheetImport projectId={projectId} disabled={loading} existingRows={meaningfulRows.length} onPrepared={applyAiPreview} onBusyChange={setAiBusy} />
        {aiIssues.length > 0 && (
          <div className="mb-3 rounded-control border p-3 text-sm" style={{ borderColor: "var(--line)", color: aiErrors.length ? "var(--danger)" : "var(--muted)" }}>
            <p className="font-medium">{aiErrors.length ? "Corrija os campos abaixo para importar:" : "Confira os dados antes de importar:"}</p>
            <ul className="mt-1 list-disc pl-5">{aiIssues.slice(0,25).map((issue,i) => <li key={i}>Produto {issue.row} · {issue.field}: {issue.message}</li>)}</ul>
            {aiIssues.length > 25 && <p className="mt-1">Mais {aiIssues.length - 25} aviso(s). Os avisos são atualizados ao editar a grade.</p>}
          </div>
        )}
        <fieldset disabled={loading || aiBusy} className="min-w-0">
          <SpreadsheetGrid rows={gridRows} onChange={updateGrid} onSourceChange={changeSource} projectId={projectId} showParentSku />
        </fieldset>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4" style={{ borderColor: "var(--line)" }}>
          <Button onClick={submit} disabled={!expandedRows.length || loading || aiBusy || aiErrors.length > 0}>
            <Send size={16} /> {loading ? "Importando..." : `Importar ${expandedRows.length || 0} linhas`}
          </Button>
          <span className="text-sm" style={{ color: "var(--muted)" }}>
            {meaningfulRows.length ? `${meaningfulRows.length} linha(s) na planilha` : "Planilha vazia"}
            {expandedRows.length > meaningfulRows.length && (
              <span className="ml-1 font-medium" style={{ color: "var(--info)" }}>
                · grade expandida: {meaningfulRows.length} viram {expandedRows.length}
              </span>
            )}
          </span>
          {result?.ok && <Link className="text-sm font-medium hover:underline" style={{ color: "var(--info)" }} href="/dashboard">Ver produtos no dashboard</Link>}
        </div>
        {result?.error && (
          <div
            className="mt-4 rounded-card p-3 text-sm font-medium"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            {result.error}
          </div>
        )}
      </Panel>

      {progress.total > 0 && (
        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Andamento da importação</h2>
            <ProgressPill label="Concluidos" value={`${progress.done}/${progress.total}`} tone="muted" />
            <ProgressPill label="OK" value={progress.ok} tone="ok" />
            <ProgressPill label="Falhas" value={progress.failed} tone={progress.failed ? "danger" : "muted"} />
            <ProgressPill label="Restantes" value={Math.max(progress.total - progress.done, 0)} tone="muted" />
          </div>
          {activeIndex !== null && liveRows[activeIndex] && (
            <div
              className="mb-3 rounded-card px-3 py-2 text-sm"
              style={{ background: "color-mix(in srgb, var(--info) 12%, transparent)", color: "var(--ink)" }}
            >
              <span className="font-semibold">Processando agora:</span> linha {liveRows[activeIndex].rowNumber} · {liveRows[activeIndex].name || "-"} · SKU {liveRows[activeIndex].sku || "-"}
            </div>
          )}
          <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`, background: "var(--neon)" }}
            />
          </div>
        </Panel>
      )}

      {visibleLiveRows.length > 0 && (
        <Panel variant="flat" className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileSpreadsheet size={18} style={{ color: "var(--muted)" }} />
            <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Produtos pesquisados no Mercado Livre</h2>
            {result?.ok && <Link className="text-sm font-medium hover:underline" style={{ color: "var(--info)" }} href="/dashboard">Ver produtos no dashboard</Link>}
          </div>
          {result && (
            <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
              Total: {result.total} · Importados: {result.imported} · Falhas: {result.failed} · Variações ocultas: {liveRows.filter((row) => row.status === "skipped").length}
              {liveRows.some((row) => row.status === "prohibited") && (
                <span className="ml-1 font-bold" style={{ color: "var(--danger)" }}>· Proibidos em marketplace: {liveRows.filter((row) => row.status === "prohibited").length} (veja o destaque no dashboard)</span>
              )}
            </p>
          )}
          <div className="max-h-80 overflow-auto rounded-card border" style={{ borderColor: "var(--line)" }}>
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
                <tr><th className="px-3 py-2">Linha</th><th className="px-3 py-2">Produto</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Link ML</th><th className="px-3 py-2">Candidatos</th><th className="px-3 py-2">Score</th><th className="px-3 py-2">Erro</th></tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]" style={{ color: "var(--ink)" }}>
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
                        <span style={{ color: "var(--danger)" }}>{item.error}</span>
                      ) : item.warning ? (
                        <span style={{ color: "var(--warn)" }}>{item.warning}</span>
                      ) : (
                        <span style={{ color: "var(--muted)" }}>-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

function commonPrefixLength(a: string, b: string) {
  let index = 0;
  while (index < a.length && index < b.length && a[index].toLowerCase() === b[index].toLowerCase()) index++;
  return index;
}

function attachParentSkus(rows: Record<string, string>[]): Record<string, string>[] {
  let currentParentSku = "";
  return rows.map((row) => {
    const relationType = normalizeRelationType(row["Tipo de Produto"] ?? row.TipoProduto ?? "");
    const sku = String(row["Código SKU"] ?? row.Codigo ?? row.SKU ?? "").trim();
    // Tipo invalido segue em branco de proposito: quem recusa a planilha e a
    // rota de importacao, com a lista de linhas pro operador corrigir.
    const next: Record<string, string> = { ...row, RelationType: relationType ?? "" };

    if (relationType === "parent" || relationType === "simple") {
      currentParentSku = relationType === "parent" ? sku : "";
      return { ...next, CodigoPai: row.CodigoPai || "" };
    }

    if (relationType === "variation") {
      const parentSku = row[SHEET_PARENT_SKU_COLUMN] || row.CodigoPai || currentParentSku;
      return { ...next, CodigoPai: parentSku, [SHEET_PARENT_SKU_COLUMN]: parentSku };
    }

    return next;
  });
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

function ProgressPill({ label, value, tone = "muted" }: { label: string; value: React.ReactNode; tone?: Tone }) {
  return (
    <Chip tone={tone}>
      <span style={{ opacity: 0.75 }}>{label}</span>&nbsp;{value}
    </Chip>
  );
}

function StatusPill({ ok }: { ok: boolean }) {
  return ok ? (
    <Chip tone="ok"><CheckCircle2 size={13} className="mr-1 inline" /> OK</Chip>
  ) : (
    <Chip tone="danger"><AlertCircle size={13} className="mr-1 inline" /> Erro</Chip>
  );
}

function LiveStatusPill({ status }: { status: LiveRowStatus }) {
  if (status === "processing") return <Chip tone="info"><Loader2 size={13} className="mr-1 inline animate-spin" /> Processando</Chip>;
  if (status === "prohibited") return <Chip tone="danger"><AlertCircle size={13} className="mr-1 inline" /> Proibido</Chip>;
  if (status === "ok") return <StatusPill ok />;
  if (status === "skipped") return <Chip tone="muted">Variação</Chip>;
  if (status === "error") return <StatusPill ok={false} />;
  return <Chip tone="muted">Em fila</Chip>;
}

function LinkPill({ detected, info }: { detected: boolean; info?: string }) {
  if (!detected) return <span style={{ color: "var(--muted)" }}>-</span>;
  return (
    <Chip tone="ok">
      <LinkIcon size={13} className="mr-1 inline" /><span className="max-w-[220px] truncate align-middle">{info || "Detectado"}</span>
    </Chip>
  );
}
