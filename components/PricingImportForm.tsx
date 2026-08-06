"use client";

import { useMemo, useState } from "react";
import { ClipboardPaste, FileSpreadsheet, Loader2, Send, Upload } from "lucide-react";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { Chip, Panel } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { money, parseBrazilianNumber } from "@/lib/utils";

type LiveRowStatus = "pending" | "processing" | "ok" | "error";

type LiveRow = {
  rowNumber: number;
  sku: string;
  name: string;
  status: LiveRowStatus;
  suggestedPrice?: number | null;
  competitorAverage?: number | null;
  competitorCount?: number;
  competitivenessStatus?: string;
  error?: string;
};

const EXAMPLE_HEADER = [
  "SKU",
  "Nome do Produto",
  "Custo",
  "Preço Atual",
  "GTIN"
].join("\t");

export function PricingImportForm({ compact = false }: { compact?: boolean }) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [liveRows, setLiveRows] = useState<LiveRow[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState({ done: 0, ok: 0, failed: 0, total: 0 });
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [manualValueError, setManualValueError] = useState<string | null>(null);
  const [pricingRules, setPricingRules] = useState({
    taxPercent: "0",
    extraFixedFee: "0",
    extraPercent: "0",
    desiredMarginPercent: "20",
    desiredNetReceivable: "",
    defaultHeightCm: "",
    defaultWidthCm: "",
    defaultLengthCm: "",
    defaultWeightG: "",
    sellerReputation: "Verde / Sem reputação",
    listingType: "Clássico"
  });

  const parsed = useMemo(() => parsePastedTable(text), [text]);
  const missingColumns = parsed.headers.length ? validateHeaders(parsed.headers) : [];

  async function submit() {
    setManualValueError(null);
    if (mode === "manual") {
      const parsed = parseBrazilianNumber(pricingRules.desiredNetReceivable);
      if (parsed == null || parsed <= 0) {
        setManualValueError("Nenhum valor desejado válido informado.");
        return;
      }
    }
    setLoading(true);
    setRunId(null);
    const queue: LiveRow[] = parsed.rows.map((row, index) => ({
      rowNumber: index + 2,
      sku: String(row.SKU ?? row["Código SKU"] ?? "").trim(),
      name: String(row["Nome do Produto"] ?? row.Produto ?? row.Nome ?? "").trim(),
      status: "pending"
    }));
    setLiveRows(queue);
    setProgress({ done: 0, ok: 0, failed: 0, total: queue.length });

    const runResponse = await fetch("/api/pricing/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ totalRows: queue.length })
    });
    const runData = await runResponse.json();
    if (!runResponse.ok || !runData.ok) {
      setLoading(false);
      setProgress({ done: 0, ok: 0, failed: queue.length, total: queue.length });
      return;
    }
    setRunId(runData.runId);

    let okCount = 0;
    let failedCount = 0;

    for (let index = 0; index < parsed.rows.length; index++) {
      setActiveIndex(index);
      setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? { ...item, status: "processing", error: undefined } : item));

      try {
        const response = await fetch("/api/pricing/process", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            runId: runData.runId,
            rowNumber: index + 2,
            packageDefaults: {
              heightCm: pricingRules.defaultHeightCm,
              widthCm: pricingRules.defaultWidthCm,
              lengthCm: pricingRules.defaultLengthCm,
              weightG: pricingRules.defaultWeightG
            },
            row: {
              ...parsed.rows[index],
              "Imposto %": pricingRules.taxPercent,
              "Taxa extra fixa": pricingRules.extraFixedFee,
              "Taxa extra %": pricingRules.extraPercent,
              ...(mode === "margin"
                ? { "Margem desejada %": pricingRules.desiredMarginPercent }
                : { "Valor Líquido Desejado": pricingRules.desiredNetReceivable }),
              "Reputacao vendedor": pricingRules.sellerReputation,
              "Tipo de Anúncio": pricingRules.listingType,
              LinhaPlanilha: index + 2
            }
          })
        });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao precificar");

        okCount++;
        setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? {
          ...item,
          status: "ok",
          suggestedPrice: data.result.suggestedPrice,
          competitorAverage: data.result.competitorAverage,
          competitorCount: data.result.competitorCount,
          competitivenessStatus: data.result.competitivenessStatus
        } : item));
      } catch (error) {
        failedCount++;
        const message = error instanceof Error ? error.message : "Erro desconhecido";
        setLiveRows((prev) => prev.map((item, rowIndex) => rowIndex === index ? { ...item, status: "error", error: message } : item));
      }

      setProgress({ done: index + 1, ok: okCount, failed: failedCount, total: queue.length });
    }

    await fetch("/api/pricing/runs", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: runData.runId, status: failedCount ? "completed_with_errors" : "completed" })
    });

    setActiveIndex(null);
    setLoading(false);
    // Atualiza a secao "Ultima rodada" (revisao de concorrentes, busca em lote) sem exigir F5.
    window.location.reload();
  }

  async function pasteFromClipboard() {
    const value = await navigator.clipboard.readText();
    setText(value);
    resetProgress();
  }

  async function loadFile(file?: File) {
    if (!file) return;
    const value = await file.text();
    setText(value);
    resetProgress();
  }

  function resetProgress() {
    setRunId(null);
    setLiveRows([]);
    setActiveIndex(null);
    setProgress({ done: 0, ok: 0, failed: 0, total: 0 });
  }

  return (
    <div className="grid gap-6">
      <Panel variant="flat" className={compact ? "p-4" : "p-5"}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Planilha de precificação</h2>
            {!compact && <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Cole produtos e custos. A categoria vem do Mercado Livre; imposto, taxas e margem ficam nos campos abaixo.</p>}
          </div>
          <label
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
          >
            <Upload size={16} /> Enviar CSV
            <input className="hidden" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => loadFile(event.target.files?.[0])} />
          </label>
          <Button variant="secondary" onClick={pasteFromClipboard}><ClipboardPaste size={16} /> Colar</Button>
        </div>
        <Textarea
          className="min-h-[260px] w-full resize-y text-sm"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            resetProgress();
          }}
          placeholder={EXAMPLE_HEADER}
        />
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setMode("margin")}
            className="h-9 rounded-full px-4 text-sm font-medium transition-colors"
            style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)", border: "1px solid var(--line)" }}
          >
            Por margem
          </button>
          <button
            type="button"
            onClick={() => setMode("manual")}
            className="h-9 rounded-full px-4 text-sm font-medium transition-colors"
            style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)", border: "1px solid var(--line)" }}
          >
            Por valor desejado
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <LabeledInput
            label="Imposto %"
            value={pricingRules.taxPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, taxPercent: value }))}
          />
          <LabeledInput
            label="Taxa extra fixa"
            value={pricingRules.extraFixedFee}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraFixedFee: value }))}
          />
          <LabeledInput
            label="Taxa extra %"
            value={pricingRules.extraPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraPercent: value }))}
          />
          {mode === "margin" ? (
            <LabeledInput
              label="Margem desejada %"
              value={pricingRules.desiredMarginPercent}
              onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredMarginPercent: value }))}
            />
          ) : (
            <LabeledInput
              label="Valor desejado (líquido)"
              value={pricingRules.desiredNetReceivable}
              onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredNetReceivable: value }))}
            />
          )}
          <LabeledInput
            label="Altura padrão da embalagem (cm)"
            ariaLabel="Altura padrão da embalagem (cm)"
            value={pricingRules.defaultHeightCm}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, defaultHeightCm: value }))}
          />
          <LabeledInput
            label="Largura padrão da embalagem (cm)"
            ariaLabel="Largura padrão da embalagem (cm)"
            value={pricingRules.defaultWidthCm}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, defaultWidthCm: value }))}
          />
          <LabeledInput
            label="Comprimento padrão da embalagem (cm)"
            ariaLabel="Comprimento padrão da embalagem (cm)"
            value={pricingRules.defaultLengthCm}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, defaultLengthCm: value }))}
          />
          <LabeledInput
            label="Peso padrão (g)"
            ariaLabel="Peso padrão da embalagem (g)"
            value={pricingRules.defaultWeightG}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, defaultWeightG: value }))}
          />
          <label className="grid gap-1 text-sm">
            <span className="font-medium" style={{ color: "var(--muted)" }}>Reputação do vendedor</span>
            <Select value={pricingRules.sellerReputation} onChange={(event) => setPricingRules((prev) => ({ ...prev, sellerReputation: event.target.value }))}>
              <option>Verde / Sem reputação</option>
              <option>Amarelo</option>
              <option>Laranja / Vermelho</option>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium" style={{ color: "var(--muted)" }}>Tipo de anúncio</span>
            <Select value={pricingRules.listingType} onChange={(event) => setPricingRules((prev) => ({ ...prev, listingType: event.target.value }))}>
              <option>Clássico</option>
              <option>Premium</option>
            </Select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={submit} disabled={!parsed.rows.length || Boolean(missingColumns.length) || loading}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            {loading ? "Precificando..." : `Precificar ${parsed.rows.length || 0} linhas`}
          </Button>
          <span className="text-sm" style={{ color: "var(--muted)" }}>{parsed.headers.length ? `${parsed.headers.length} colunas detectadas` : "Nenhuma planilha colada"}</span>
          {runId && <span className="text-sm" style={{ color: "var(--muted)" }}>Rodada: <code className="font-mono">{runId}</code></span>}
        </div>
        {missingColumns.length > 0 && (
          <div
            className="mt-4 rounded-card border p-3 text-sm"
            style={{ borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)", background: "color-mix(in srgb, var(--warn) 12%, transparent)", color: "var(--warn)" }}
          >
            <p className="font-semibold">Colunas obrigatorias ausentes:</p>
            <p className="mt-1">{missingColumns.join(", ")}</p>
          </div>
        )}
        {manualValueError && (
          <div
            className="mt-4 rounded-card border p-3 text-sm"
            style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}
          >
            <p className="font-semibold">{manualValueError}</p>
          </div>
        )}
      </Panel>

      {progress.total > 0 && (
        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Andamento da precificação</h2>
            <ProgressPill label="Concluidos" value={`${progress.done}/${progress.total}`} />
            <ProgressPill label="OK" value={progress.ok} tone="ok" />
            <ProgressPill label="Falhas" value={progress.failed} tone={progress.failed ? "danger" : "muted"} />
          </div>
          {activeIndex !== null && liveRows[activeIndex] && (
            <div
              className="mb-3 rounded-card border px-3 py-2 text-sm"
              style={{ borderColor: "color-mix(in srgb, var(--info) 30%, transparent)", background: "color-mix(in srgb, var(--info) 12%, transparent)", color: "var(--info)" }}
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

      {liveRows.length > 0 && (
        <Panel variant="flat" className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <FileSpreadsheet size={18} style={{ color: "var(--muted)" }} />
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Resultado da rodada</h2>
          </div>
          <div className="max-h-96 overflow-auto rounded-card border" style={{ borderColor: "var(--line)" }}>
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
                <tr>
                  <th className="px-3 py-2">Linha</th>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Preço sugerido</th>
                  <th className="px-3 py-2">Média concorrente</th>
                  <th className="px-3 py-2">Concorrentes</th>
                  <th className="px-3 py-2">Comparacao</th>
                  <th className="px-3 py-2">Erro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {liveRows.map((row) => (
                  <tr key={row.rowNumber}>
                    <td className="px-3 py-2 tabular-nums" style={{ color: "var(--muted)" }}>{row.rowNumber}</td>
                    <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{row.name || "-"}</td>
                    <td className="px-3 py-2" style={{ color: "var(--muted)" }}><code className="font-mono">{row.sku || "-"}</code></td>
                    <td className="px-3 py-2"><StatusPill status={row.status} /></td>
                    <td className="px-3 py-2 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(row.suggestedPrice)}</td>
                    <td className="px-3 py-2 tabular-nums" style={{ color: "var(--muted)" }}>{money(row.competitorAverage)}</td>
                    <td className="px-3 py-2 tabular-nums" style={{ color: "var(--muted)" }}>{row.competitorCount ?? "-"}</td>
                    <td className="px-3 py-2" style={{ color: "var(--muted)" }}>{row.competitivenessStatus ?? "-"}</td>
                    <td className="px-3 py-2" style={{ color: "var(--danger)" }}>{row.error ?? "-"}</td>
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
  return ["Nome do Produto", "Custo"].filter((column) => !normalizedHeaders.has(normalizeHeader(column)));
}

function LabeledInput({ label, ariaLabel, value, onChange }: { label: string; ariaLabel?: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium" style={{ color: "var(--muted)" }}>{label}</span>
      <Input aria-label={ariaLabel} className="tabular-nums" value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" />
    </label>
  );
}

function normalizeHeader(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function ProgressPill({ label, value, tone = "muted" }: { label: string; value: React.ReactNode; tone?: Tone }) {
  return (
    <Chip tone={tone}>
      <span style={{ color: "var(--muted)" }}>{label}</span>&nbsp;{value}
    </Chip>
  );
}

function StatusPill({ status }: { status: LiveRowStatus }) {
  if (status === "processing") return <Chip tone="info"><Loader2 size={13} className="animate-spin" />&nbsp;Processando</Chip>;
  if (status === "ok") return <Chip tone="ok">OK</Chip>;
  if (status === "error") return <Chip tone="danger">Erro</Chip>;
  return <Chip tone="muted">Em fila</Chip>;
}
