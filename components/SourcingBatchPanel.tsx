"use client";

import { useMemo, useRef, useState } from "react";
import { Check, ImageOff, Loader2, Play, Plus, Send, StopCircle, Trash2 } from "lucide-react";
import { Button, Card, Input, Textarea } from "@/components/ui";

type CandidateOption = { id: string; name: string; thumbnail: string | null; via: "gtin" | "nome"; score: number; categoryId: string | null };

type Analysis = {
  inputName: string;
  cost: number | null;
  matched: boolean;
  matchVia: "gtin" | "nome" | "link" | null;
  matchConfidence: "alta" | "media" | "baixa";
  productName: string | null;
  productImage: string | null;
  categoryName: string | null;
  permalink: string | null;
  competitors: number;
  priceMedian: number | null;
  soldTotal: number;
  highlightPosition: number | null;
  netClassic: number | null;
  marginPct: number | null;
  hasData: boolean;
  candidateOptions: CandidateOption[];
  demandScore: number;
  competitionScore: number;
  marginScore: number;
  score: number;
  verdict: "otima" | "boa" | "razoavel" | "fraca" | "sem_dados";
  notes: string[];
};

type GridRow = { nome: string; gtin: string; custo: string };
type ResultRow = {
  id: string;
  inputName: string;
  gtin: string | null;
  cost: number | null;
  state: "pending" | "running" | "done" | "error";
  error?: string;
  analysis: Analysis | null;
  chosen: boolean;
  sent?: boolean;
};

const money = (n: number | null | undefined) => (n == null ? "—" : `R$ ${n.toFixed(0)}`);

const VERDICT: Record<Analysis["verdict"], { label: string; cls: string }> = {
  otima: { label: "Ótima", cls: "bg-emerald-100 text-emerald-800" },
  boa: { label: "Boa", cls: "bg-emerald-50 text-emerald-700" },
  razoavel: { label: "Razoável", cls: "bg-amber-100 text-amber-800" },
  fraca: { label: "Fraca", cls: "bg-red-100 text-red-700" },
  sem_dados: { label: "Sem dados", cls: "bg-slate-100 text-slate-600" }
};

function emptyRow(): GridRow {
  return { nome: "", gtin: "", custo: "" };
}

// Cola da planilha: detecta cabecalho (nome/codigo de barras/custo) ou cai no
// posicional (col1 nome, col2 codigo, col3 custo).
function parsePaste(text: string): GridRow[] {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.split(delimiter))
    .filter((cells) => cells.some((c) => c.trim()));
  if (!rows.length) return [];
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const head = rows[0].map(norm);
  const idxNome = head.findIndex((h) => h.includes("nome") || h.includes("produto") || h.includes("descri"));
  const idxGtin = head.findIndex((h) => h.includes("gtin") || h.includes("ean") || h.includes("barra"));
  const idxCusto = head.findIndex((h) => h.includes("custo"));
  const hasHeader = idxNome >= 0 || idxGtin >= 0 || idxCusto >= 0;
  const body = hasHeader ? rows.slice(1) : rows;
  const cn = hasHeader && idxNome >= 0 ? idxNome : 0;
  const cg = hasHeader && idxGtin >= 0 ? idxGtin : 1;
  const cc = hasHeader && idxCusto >= 0 ? idxCusto : 2;
  return body
    .map((r) => ({ nome: (r[cn] ?? "").trim(), gtin: (r[cg] ?? "").replace(/\D/g, ""), custo: (r[cc] ?? "").trim() }))
    .filter((r) => r.nome || r.gtin);
}

export function SourcingBatchPanel() {
  const [rows, setRows] = useState<GridRow[]>([emptyRow(), emptyRow(), emptyRow()]);
  const [name, setName] = useState("");
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState("");
  const [results, setResults] = useState<ResultRow[]>([]);
  const [error, setError] = useState("");
  const stopRef = useRef(false);

  const validRows = rows.filter((r) => r.nome.trim() || r.gtin.trim());
  const done = results.filter((r) => r.state === "done" || r.state === "error").length;

  function setRow(i: number, patch: Partial<GridRow>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, emptyRow()]);
  }
  function removeRow(i: number) {
    setRows((prev) => (prev.length <= 1 ? [emptyRow()] : prev.filter((_, idx) => idx !== i)));
  }
  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const text = e.clipboardData.getData("text");
    if (!text || (!text.includes("\t") && !text.includes("\n") && !text.includes(";"))) return;
    e.preventDefault();
    const parsed = parsePaste(text);
    if (parsed.length) setRows(parsed.concat(emptyRow()));
  }

  async function run() {
    if (!validRows.length) {
      setError("Adicione ao menos um produto (nome ou código de barras).");
      return;
    }
    setError("");
    stopRef.current = false;
    setRunning(true);
    setResults([]);
    try {
      const res = await fetch("/api/sourcing/batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() || undefined, items: validRows.map((r) => ({ nome: r.nome, gtin: r.gtin, cost: r.custo })) })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar a lista.");
      const items: Array<{ id: string; inputName: string; gtin: string | null; cost: number | null }> = data.items;
      setResults(items.map((it) => ({ id: it.id, inputName: it.inputName, gtin: it.gtin, cost: it.cost, state: "pending", analysis: null, chosen: false })));

      for (const it of items) {
        if (stopRef.current) break;
        setCurrent(it.inputName);
        setResults((prev) => prev.map((r) => (r.id === it.id ? { ...r, state: "running" } : r)));
        try {
          const ar = await fetch(`/api/sourcing/batches/${data.batchId}/analyze-item`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ itemId: it.id })
          });
          const ad = await ar.json();
          setResults((prev) =>
            prev.map((r) =>
              r.id === it.id ? { ...r, state: ad.ok ? "done" : "error", error: ad.ok ? undefined : ad.error, analysis: ad.ok ? ad.analysis : null } : r
            )
          );
        } catch (e) {
          setResults((prev) => prev.map((r) => (r.id === it.id ? { ...r, state: "error", error: e instanceof Error ? e.message : "falhou" } : r)));
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao rodar a lista.");
    } finally {
      setRunning(false);
      setCurrent("");
    }
  }

  async function choose(itemId: string, opt: CandidateOption) {
    setResults((prev) => prev.map((r) => (r.id === itemId ? { ...r, state: "running" } : r)));
    try {
      const res = await fetch(`/api/sourcing/items/${itemId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "choose", catalogId: opt.id, categoryId: opt.categoryId })
      });
      const data = await res.json();
      setResults((prev) =>
        prev.map((r) => (r.id === itemId ? { ...r, state: data.ok ? "done" : "error", error: data.ok ? undefined : data.error, analysis: data.ok ? data.analysis : r.analysis } : r))
      );
    } catch {
      setResults((prev) => prev.map((r) => (r.id === itemId ? { ...r, state: "error" } : r)));
    }
  }

  async function toggleChosen(itemId: string, chosen: boolean) {
    setResults((prev) => prev.map((r) => (r.id === itemId ? { ...r, chosen } : r)));
    await fetch(`/api/sourcing/items/${itemId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "toggle-chosen", chosen })
    }).catch(() => {});
  }

  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState("");
  // Envia os itens MARCADOS pra curadoria: reusa o mesmo import do produto
  // (/api/curation/products/process) - cria o ProductReview no projeto atual, ja
  // com o lookup/candidatos (GTIN). Um por requisicao (igual ao lote).
  async function sendChosen() {
    const chosen = results.filter((r) => r.chosen && !r.sent);
    if (!chosen.length) {
      setSentMsg("Marque ao menos um produto (checkbox) para enviar.");
      return;
    }
    setSending(true);
    setSentMsg("");
    let ok = 0;
    for (const item of chosen) {
      const row = {
        Nome: item.inputName,
        "GTIN/EAN (Código de Barras)": item.gtin ?? "",
        Custo: item.cost != null ? String(item.cost) : ""
      };
      try {
        const res = await fetch("/api/curation/products/process", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ row })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          ok += 1;
          setResults((prev) => prev.map((r) => (r.id === item.id ? { ...r, sent: true } : r)));
        }
      } catch {
        /* segue para o proximo */
      }
    }
    setSending(false);
    setSentMsg(`${ok}/${chosen.length} enviado(s) pra curadoria do projeto. Veja em Produtos / Dashboard.`);
  }

  const ranked = useMemo(() => {
    return [...results].sort((a, b) => {
      const sa = a.analysis?.hasData ? a.analysis.score : -1;
      const sb = b.analysis?.hasData ? b.analysis.score : -1;
      return sb - sa;
    });
  }, [results]);

  return (
    <div className="grid gap-4">
      <Card className="p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Nome da lista (opcional)</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Lista fornecedor X" disabled={running} />
          </label>
          <Button onClick={run} disabled={running || !validRows.length}>
            {running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />} Analisar lista ({validRows.length})
          </Button>
          {running && (
            <Button variant="secondary" onClick={() => (stopRef.current = true)}>
              <StopCircle size={16} /> Parar
            </Button>
          )}
        </div>

        <p className="mb-2 text-xs text-slate-500">
          Cole da planilha (Nome · Código de barras · Custo) ou preencha abaixo. O <strong>código de barras</strong> deixa o match confiável; sem ele, casa pelo nome (menos preciso).
        </p>

        <PasteBox onPaste={handlePaste} disabled={running} />

        <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">Nome do produto</th>
                <th className="w-44 px-3 py-2 font-semibold">Código de barras</th>
                <th className="w-28 px-3 py-2 font-semibold">Custo</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="px-2 py-1">
                    <input className="w-full rounded border-0 bg-transparent px-1 py-1 outline-none focus:bg-slate-50" value={r.nome} onChange={(e) => setRow(i, { nome: e.target.value })} placeholder="Ex: Apple iPhone 15 128GB" disabled={running} />
                  </td>
                  <td className="px-2 py-1">
                    <input className="w-full rounded border-0 bg-transparent px-1 py-1 font-mono text-xs outline-none focus:bg-slate-50" value={r.gtin} onChange={(e) => setRow(i, { gtin: e.target.value.replace(/\D/g, "") })} placeholder="7891234567890" disabled={running} />
                  </td>
                  <td className="px-2 py-1">
                    <input className="w-full rounded border-0 bg-transparent px-1 py-1 outline-none focus:bg-slate-50" value={r.custo} onChange={(e) => setRow(i, { custo: e.target.value })} placeholder="R$" disabled={running} />
                  </td>
                  <td className="px-2 py-1 text-center">
                    <button onClick={() => removeRow(i)} disabled={running} className="text-slate-300 hover:text-red-500 disabled:opacity-40">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={addRow} disabled={running} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline disabled:opacity-40">
          <Plus size={13} /> adicionar linha
        </button>

        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
        {running && current && (
          <p className="mt-3 text-sm text-slate-600">
            <Loader2 size={14} className="mr-1 inline animate-spin" /> analisando: <strong>{current}</strong> ({done}/{results.length})
          </p>
        )}
      </Card>

      {results.length > 0 && (
        <ResultsTable
          ranked={ranked}
          onChoose={choose}
          onToggleChosen={toggleChosen}
          onSendChosen={sendChosen}
          sending={sending}
          sentMsg={sentMsg}
          chosenCount={results.filter((r) => r.chosen && !r.sent).length}
        />
      )}
    </div>
  );
}

function PasteBox({ onPaste, disabled }: { onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void; disabled: boolean }) {
  const [val, setVal] = useState("");
  return (
    <Textarea
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onPaste={(e) => {
        onPaste(e);
        setVal("");
      }}
      disabled={disabled}
      rows={2}
      placeholder="Cole aqui as linhas da planilha (Ctrl/Cmd+V) — Nome, Código de barras, Custo"
      className="font-mono text-xs"
    />
  );
}

function ResultsTable({
  ranked,
  onChoose,
  onToggleChosen,
  onSendChosen,
  sending,
  sentMsg,
  chosenCount
}: {
  ranked: ResultRow[];
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
  onSendChosen: () => void;
  sending: boolean;
  sentMsg: string;
  chosenCount: number;
}) {
  const matched = ranked.filter((r) => r.analysis?.matched).length;
  const withData = ranked.filter((r) => r.analysis?.hasData).length;
  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">Resultados</h2>
          <p className="text-xs text-slate-500">
            {matched} casados · {withData} com dados de mercado · {ranked.length} no total
          </p>
        </div>
        <Button variant="secondary" onClick={onSendChosen} disabled={sending || chosenCount === 0} title="Cria os produtos marcados na curadoria do projeto">
          {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Enviar marcados pra curadoria ({chosenCount})
        </Button>
      </div>
      {sentMsg && <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{sentMsg}</p>}
      <div className="space-y-2">
        {ranked.map((r, i) => (
          <ResultItem key={r.id} row={r} rank={i + 1} onChoose={onChoose} onToggleChosen={onToggleChosen} />
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-400">
        Score = demanda 40% · espaço de concorrência 25% · margem 35%. Demanda por posição nos mais vendidos / concorrência (a API não expõe vendas exatas).
      </p>
    </Card>
  );
}

function ResultItem({
  row,
  rank,
  onChoose,
  onToggleChosen
}: {
  row: ResultRow;
  rank: number;
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
}) {
  const [picking, setPicking] = useState(false);
  const a = row.analysis;
  const lowConf = a?.matched && a.matchConfidence === "baixa";
  const needsAttention = !a?.matched || lowConf;

  return (
    <div className={`rounded-lg border p-3 ${needsAttention ? "border-amber-200 bg-amber-50/40" : "border-slate-200"}`}>
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 text-center text-sm font-bold text-slate-400">{a?.hasData ? rank : "—"}</span>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
          {a?.productImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.productImage} alt="" className="h-full w-full object-contain" />
          ) : (
            <ImageOff size={16} className="text-slate-300" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-slate-900">{a?.productName || row.inputName}</p>
            {a?.matchVia === "gtin" && <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">GTIN</span>}
            {a?.matchVia === "nome" && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">nome</span>}
          </div>
          <p className="truncate text-xs text-slate-400">
            buscou: {row.inputName}
            {a?.permalink && (
              <>
                {" · "}
                <a href={a.permalink} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                  ver no ML
                </a>
              </>
            )}
          </p>
        </div>

        {/* metricas rapidas */}
        {a?.hasData && (
          <div className="hidden shrink-0 gap-4 text-right text-xs text-slate-600 sm:flex">
            <Metric label="demanda" value={`${a.demandScore}`} sub={a.highlightPosition ? `top ${a.highlightPosition}` : `${a.competitors} conc.`} />
            <Metric label="mediana" value={money(a.priceMedian)} sub={a.netClassic != null ? `sobra ${money(a.netClassic)}` : ""} />
            <Metric label="margem" value={a.marginPct != null ? `${a.marginPct.toFixed(0)}%` : "—"} sub={a.cost != null ? `custo ${money(a.cost)}` : "sem custo"} />
          </div>
        )}

        <div className="flex shrink-0 flex-col items-end gap-1">
          {row.state === "running" && <Loader2 size={16} className="animate-spin text-slate-400" />}
          {row.state === "pending" && <span className="text-xs text-slate-300">na fila</span>}
          {row.state === "error" && <span className="text-xs font-medium text-red-600">erro</span>}
          {a && (a.matched || row.state === "done") && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${VERDICT[a.verdict].cls}`}>{VERDICT[a.verdict].label}</span>
          )}
          {a?.hasData && <span className="text-[11px] text-slate-400">score {a.score}</span>}
        </div>

        {row.sent ? (
          <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-emerald-600" title="Enviado pra curadoria">
            <Check size={13} /> enviado
          </span>
        ) : (
          a?.matched && (
            <label className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-slate-500" title="Marcar para enviar pra curadoria">
              <input type="checkbox" checked={row.chosen} onChange={(e) => onToggleChosen(row.id, e.target.checked)} />
            </label>
          )
        )}
      </div>

      {/* atencao: nao casou ou confianca baixa -> escolher anuncio */}
      {needsAttention && row.state === "done" && (
        <div className="mt-2 border-t border-amber-200/60 pt-2">
          <div className="flex items-center justify-between">
            <p className="text-xs text-amber-800">
              {a?.matched ? "Match incerto — confira se é o produto certo." : a?.notes?.[0] || "Não encontrei no catálogo do ML."}
            </p>
            {a && a.candidateOptions.length > 0 && (
              <button onClick={() => setPicking((v) => !v)} className="text-xs font-semibold text-blue-700 hover:underline">
                {picking ? "fechar" : "escolher o anúncio certo"}
              </button>
            )}
          </div>
          {picking && a && (
            <div className="mt-2 grid gap-1.5">
              {a.candidateOptions.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => {
                    onChoose(row.id, opt);
                    setPicking(false);
                  }}
                  className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left text-xs hover:border-blue-300 hover:bg-blue-50"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-100 bg-slate-50">
                    {opt.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={opt.thumbnail} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <ImageOff size={12} className="text-slate-300" />
                    )}
                  </div>
                  <span className="min-w-0 flex-1 truncate text-slate-700">{opt.name}</span>
                  {opt.via === "gtin" && <span className="rounded bg-emerald-100 px-1 text-[9px] font-bold text-emerald-700">GTIN</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="min-w-[60px]">
      <p className="text-[10px] uppercase text-slate-400">{label}</p>
      <p className="font-semibold text-slate-800">{value}</p>
      {sub && <p className="text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
}
