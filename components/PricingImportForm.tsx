"use client";

import { useMemo, useState } from "react";
import { ClipboardPaste, FileSpreadsheet, Loader2, Send, Upload } from "lucide-react";
import { Button, Card, Input, Select, Textarea } from "@/components/ui";
import { money } from "@/lib/utils";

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

export function PricingImportForm() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [liveRows, setLiveRows] = useState<LiveRow[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState({ done: 0, ok: 0, failed: 0, total: 0 });
  const [pricingRules, setPricingRules] = useState({
    taxPercent: "0",
    extraFixedFee: "0",
    extraPercent: "0",
    desiredMarginPercent: "20",
    shippingCostAmount: "0",
    defaultWeightG: "",
    sellerReputation: "Verde / Sem reputação",
    listingType: "Clássico"
  });

  const parsed = useMemo(() => parsePastedTable(text), [text]);
  const missingColumns = parsed.headers.length ? validateHeaders(parsed.headers) : [];

  async function submit() {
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
            row: {
              ...parsed.rows[index],
              "Imposto %": pricingRules.taxPercent,
              "Taxa extra fixa": pricingRules.extraFixedFee,
              "Taxa extra %": pricingRules.extraPercent,
              "Margem desejada %": pricingRules.desiredMarginPercent,
              "Custo frete grátis": pricingRules.shippingCostAmount,
              "Reputacao vendedor": pricingRules.sellerReputation,
              "Peso padrao g": pricingRules.defaultWeightG,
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
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h2 className="text-base font-semibold">Planilha de precificacao</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Cole produtos e custos. A categoria vem do Mercado Livre; imposto, taxas e margem ficam nos campos abaixo.</p>
          </div>
          <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload size={16} /> Enviar CSV
            <input className="hidden" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => loadFile(event.target.files?.[0])} />
          </label>
          <Button variant="secondary" onClick={pasteFromClipboard}><ClipboardPaste size={16} /> Colar</Button>
        </div>
        <Textarea
          className="min-h-[260px] w-full resize-y font-mono text-sm"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            resetProgress();
          }}
          placeholder={EXAMPLE_HEADER}
        />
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
          <LabeledInput
            label="Margem desejada %"
            value={pricingRules.desiredMarginPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredMarginPercent: value }))}
          />
          <LabeledInput
            label="Custo frete grátis"
            value={pricingRules.shippingCostAmount}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, shippingCostAmount: value }))}
          />
          <LabeledInput
            label="Peso padrão (g)"
            value={pricingRules.defaultWeightG}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, defaultWeightG: value }))}
          />
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-slate-700 dark:text-slate-300">Reputação do vendedor</span>
            <Select value={pricingRules.sellerReputation} onChange={(event) => setPricingRules((prev) => ({ ...prev, sellerReputation: event.target.value }))}>
              <option>Verde / Sem reputação</option>
              <option>Amarelo</option>
              <option>Laranja / Vermelho</option>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-slate-700 dark:text-slate-300">Tipo de anúncio</span>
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
          <span className="text-sm text-slate-600 dark:text-slate-300">{parsed.headers.length ? `${parsed.headers.length} colunas detectadas` : "Nenhuma planilha colada"}</span>
          {runId && <span className="text-sm text-slate-500 dark:text-slate-400">Rodada: {runId}</span>}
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
            <h2 className="mr-auto text-base font-semibold">Andamento da precificacao</h2>
            <ProgressPill label="Concluidos" value={`${progress.done}/${progress.total}`} />
            <ProgressPill label="OK" value={progress.ok} tone="success" />
            <ProgressPill label="Falhas" value={progress.failed} tone={progress.failed ? "danger" : "neutral"} />
          </div>
          {activeIndex !== null && liveRows[activeIndex] && (
            <div className="mb-3 rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-950">
              <span className="font-semibold">Processando agora:</span> linha {liveRows[activeIndex].rowNumber} · {liveRows[activeIndex].name || "-"} · SKU {liveRows[activeIndex].sku || "-"}
            </div>
          )}
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-slate-900 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
        </Card>
      )}

      {liveRows.length > 0 && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <FileSpreadsheet size={18} />
            <h2 className="text-base font-semibold">Resultado da rodada</h2>
          </div>
          <div className="max-h-96 overflow-auto rounded-md border border-slate-200 dark:border-slate-700">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-100 dark:bg-slate-800 text-xs uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Linha</th>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Preco sugerido</th>
                  <th className="px-3 py-2">Media concorrente</th>
                  <th className="px-3 py-2">Concorrentes</th>
                  <th className="px-3 py-2">Comparacao</th>
                  <th className="px-3 py-2">Erro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {liveRows.map((row) => (
                  <tr key={row.rowNumber}>
                    <td className="px-3 py-2">{row.rowNumber}</td>
                    <td className="px-3 py-2">{row.name || "-"}</td>
                    <td className="px-3 py-2">{row.sku || "-"}</td>
                    <td className="px-3 py-2"><StatusPill status={row.status} /></td>
                    <td className="px-3 py-2">{money(row.suggestedPrice)}</td>
                    <td className="px-3 py-2">{money(row.competitorAverage)}</td>
                    <td className="px-3 py-2">{row.competitorCount ?? "-"}</td>
                    <td className="px-3 py-2">{row.competitivenessStatus ?? "-"}</td>
                    <td className="px-3 py-2 text-red-700">{row.error ?? "-"}</td>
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

function LabeledInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
      <Input value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" />
    </label>
  );
}

function normalizeHeader(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function ProgressPill({ label, value, tone = "neutral" }: { label: string; value: React.ReactNode; tone?: "neutral" | "success" | "danger" }) {
  const toneClass = tone === "success" ? "bg-emerald-50 text-emerald-800" : tone === "danger" ? "bg-red-50 text-red-800" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
  return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${toneClass}`}><span className="text-slate-500 dark:text-slate-400">{label}</span>{value}</span>;
}

function StatusPill({ status }: { status: LiveRowStatus }) {
  if (status === "processing") return <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800"><Loader2 size={13} className="animate-spin" /> Processando</span>;
  if (status === "ok") return <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">OK</span>;
  if (status === "error") return <span className="inline-flex rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800">Erro</span>;
  return <span className="inline-flex rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300">Em fila</span>;
}
