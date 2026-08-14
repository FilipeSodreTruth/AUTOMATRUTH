"use client";

import React, { useMemo, useRef, useState } from "react";
import { Check, ImageOff, Loader2, Play, Plus, Send, StopCircle, Trash2 } from "lucide-react";
import { Button, Input, Textarea } from "@/components/ui";
import { Chip, Panel, Score, StatTile } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { useShiftClickRange } from "@/components/useShiftClickRange";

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

const VERDICT: Record<Analysis["verdict"], { label: string; tone: Tone }> = {
  otima: { label: "Ótima", tone: "ok" },
  boa: { label: "Boa", tone: "ok" },
  razoavel: { label: "Razoável", tone: "warn" },
  fraca: { label: "Fraca", tone: "danger" },
  sem_dados: { label: "Sem dados", tone: "muted" }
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

  const range = useShiftClickRange<string>();

  async function toggleChosen(itemId: string, chosen: boolean) {
    const ids = range.resolveRangeIds(
      itemId,
      ranked.filter((r) => !r.sent && r.analysis?.matched).map((r) => r.id)
    );
    setResults((prev) => prev.map((r) => (ids.includes(r.id) ? { ...r, chosen } : r)));
    await Promise.all(
      ids.map((id) =>
        fetch(`/api/sourcing/items/${id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "toggle-chosen", chosen })
        }).catch(() => {})
      )
    );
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
      <Panel variant="showcase" className="p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Nome da lista (opcional)</span>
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

        <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>
          Cole da planilha (Nome · Código de barras · Custo) ou preencha abaixo. O <strong>código de barras</strong> deixa o match confiável; sem ele, casa pelo nome (menos preciso).
        </p>

        <PasteBox onPaste={handlePaste} disabled={running} />

        <div className="mt-3 overflow-hidden rounded-card border" style={{ borderColor: "var(--line)" }}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase" style={{ background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th className="px-3 py-2 font-semibold">Nome do produto</th>
                <th className="w-44 px-3 py-2 font-semibold">Código de barras</th>
                <th className="w-28 px-3 py-2 font-semibold">Custo</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t" style={{ borderColor: "var(--line)" }}>
                  <td className="px-2 py-1">
                    <input
                      className="w-full rounded border-0 bg-transparent px-1 py-1 outline-none"
                      style={{ color: "var(--ink)" }}
                      value={r.nome}
                      onChange={(e) => setRow(i, { nome: e.target.value })}
                      placeholder="Ex: Apple iPhone 15 128GB"
                      disabled={running}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      className="w-full rounded border-0 bg-transparent px-1 py-1 tabular-nums text-xs outline-none"
                      style={{ color: "var(--ink)" }}
                      value={r.gtin}
                      onChange={(e) => setRow(i, { gtin: e.target.value.replace(/\D/g, "") })}
                      placeholder="7891234567890"
                      disabled={running}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      className="w-full rounded border-0 bg-transparent px-1 py-1 outline-none"
                      style={{ color: "var(--ink)" }}
                      value={r.custo}
                      onChange={(e) => setRow(i, { custo: e.target.value })}
                      placeholder="R$"
                      disabled={running}
                    />
                  </td>
                  <td className="px-2 py-1 text-center">
                    <button
                      onClick={() => removeRow(i)}
                      disabled={running}
                      className="disabled:opacity-40"
                      style={{ color: "var(--muted)" }}
                      onMouseEnter={(e) => (e.currentTarget.style.color = "var(--danger)")}
                      onMouseLeave={(e) => (e.currentTarget.style.color = "var(--muted)")}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={addRow} disabled={running} className="mt-2 inline-flex items-center gap-1 text-xs font-medium hover:underline disabled:opacity-40" style={{ color: "var(--green-text)" }}>
          <Plus size={13} /> adicionar linha
        </button>

        {error && (
          <p
            className="mt-3 rounded-card px-3 py-2 text-sm font-medium"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            {error}
          </p>
        )}
        {running && current && (
          <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>
            <Loader2 size={14} className="mr-1 inline animate-spin" /> analisando: <strong style={{ color: "var(--ink)" }}>{current}</strong> ({done}/{results.length})
          </p>
        )}
      </Panel>

      {results.length > 0 && (
        <ResultsTable
          ranked={ranked}
          onChoose={choose}
          onToggleChosen={toggleChosen}
          onCheckboxClick={range.onCheckboxClick}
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
      className="text-xs"
    />
  );
}

function ResultsTable({
  ranked,
  onChoose,
  onToggleChosen,
  onCheckboxClick,
  onSendChosen,
  sending,
  sentMsg,
  chosenCount
}: {
  ranked: ResultRow[];
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onSendChosen: () => void;
  sending: boolean;
  sentMsg: string;
  chosenCount: number;
}) {
  const matched = ranked.filter((r) => r.analysis?.matched).length;
  const withData = ranked.filter((r) => r.analysis?.hasData).length;
  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold" style={{ color: "var(--ink)" }}>Resultados</h2>
        <Button variant="secondary" onClick={onSendChosen} disabled={sending || chosenCount === 0} title="Cria os produtos marcados na curadoria do projeto">
          {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Enviar marcados pra curadoria ({chosenCount})
        </Button>
      </div>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <StatTile label="Casados" value={matched} />
        <StatTile label="Com dados" value={withData} accent />
        <StatTile label="Total" value={ranked.length} />
      </div>
      {sentMsg && (
        <p
          className="mb-3 rounded-card px-3 py-2 text-sm font-medium"
          style={{ background: "color-mix(in srgb, var(--ok) 14%, transparent)", color: "var(--ok)" }}
        >
          {sentMsg}
        </p>
      )}
      <div className="space-y-2">
        {ranked.map((r, i) => (
          <ResultItem key={r.id} row={r} rank={i + 1} onChoose={onChoose} onToggleChosen={onToggleChosen} onCheckboxClick={onCheckboxClick} />
        ))}
      </div>
      <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
        Score = demanda 40% · espaço de concorrência 25% · margem 35%. Demanda por posição nos mais vendidos / concorrência (a API não expõe vendas exatas).
      </p>
    </Panel>
  );
}

function ResultItem({
  row,
  rank,
  onChoose,
  onToggleChosen,
  onCheckboxClick
}: {
  row: ResultRow;
  rank: number;
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
}) {
  const [picking, setPicking] = useState(false);
  const a = row.analysis;
  const lowConf = a?.matched && a.matchConfidence === "baixa";
  const needsAttention = !a?.matched || lowConf;

  return (
    <div
      className="rounded-card border p-3"
      style={
        needsAttention
          ? { borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)", background: "color-mix(in srgb, var(--warn) 8%, transparent)" }
          : { borderColor: "var(--line)" }
      }
    >
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 text-center text-sm font-bold" style={{ color: "var(--muted)" }}>{a?.hasData ? rank : "—"}</span>
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
          {a?.productImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.productImage} alt="" className="h-full w-full object-contain" />
          ) : (
            <ImageOff size={16} style={{ color: "var(--muted)" }} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium" style={{ color: "var(--ink)" }}>{a?.productName || row.inputName}</p>
            {a?.matchVia === "gtin" && <Chip tone="ok">GTIN</Chip>}
            {a?.matchVia === "nome" && <Chip tone="muted">nome</Chip>}
          </div>
          <p className="truncate text-xs" style={{ color: "var(--muted)" }}>
            buscou: {row.inputName}
            {a?.permalink && (
              <>
                {" · "}
                <a href={a.permalink} target="_blank" rel="noreferrer" className="hover:underline" style={{ color: "var(--info)" }}>
                  ver no ML
                </a>
              </>
            )}
          </p>
        </div>

        {/* metricas rapidas */}
        {a?.hasData && (
          <div className="hidden shrink-0 gap-4 text-right text-xs sm:flex" style={{ color: "var(--muted)" }}>
            <Metric label="demanda" value={`${a.demandScore}`} sub={a.highlightPosition ? `top ${a.highlightPosition}` : `${a.competitors} conc.`} />
            <Metric label="mediana" value={money(a.priceMedian)} sub={a.netClassic != null ? `sobra ${money(a.netClassic)}` : ""} />
            <Metric label="margem" value={a.marginPct != null ? `${a.marginPct.toFixed(0)}%` : "—"} sub={a.cost != null ? `custo ${money(a.cost)}` : "sem custo"} />
          </div>
        )}

        <div className="flex shrink-0 flex-col items-end gap-1">
          {row.state === "running" && <Loader2 size={16} className="animate-spin" style={{ color: "var(--muted)" }} />}
          {row.state === "pending" && <span className="text-xs" style={{ color: "var(--muted)" }}>na fila</span>}
          {row.state === "error" && <span className="text-xs font-medium" style={{ color: "var(--danger)" }}>erro</span>}
          {a && (a.matched || row.state === "done") && <Chip tone={VERDICT[a.verdict].tone}>{VERDICT[a.verdict].label}</Chip>}
          {a?.hasData && (
            <span className="text-[11px]" style={{ color: "var(--muted)" }}>
              score <Score value={a.score} />
            </span>
          )}
        </div>

        {row.sent ? (
          <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium" style={{ color: "var(--ok)" }} title="Enviado pra curadoria">
            <Check size={13} /> enviado
          </span>
        ) : (
          a?.matched && (
            <label className="flex shrink-0 cursor-pointer items-center gap-1 text-xs" style={{ color: "var(--muted)" }} title="Marcar para enviar pra curadoria">
              <input type="checkbox" checked={row.chosen} onClick={onCheckboxClick} onChange={(e) => onToggleChosen(row.id, e.target.checked)} />
            </label>
          )
        )}
      </div>

      {/* atencao: nao casou ou confianca baixa -> escolher anuncio */}
      {needsAttention && row.state === "done" && (
        <div className="mt-2 border-t pt-2" style={{ borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)" }}>
          <div className="flex items-center justify-between">
            <p className="text-xs" style={{ color: "var(--warn)" }}>
              {a?.matched ? "Match incerto — confira se é o produto certo." : a?.notes?.[0] || "Não encontrei no catálogo do ML."}
            </p>
            {a && a.candidateOptions.length > 0 && (
              <button onClick={() => setPicking((v) => !v)} className="text-xs font-semibold hover:underline" style={{ color: "var(--info)" }}>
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
                  className="flex items-center gap-2 rounded-full border px-2 py-1.5 text-left text-xs hover:border-[color:var(--info)]"
                  style={{ borderColor: "var(--line)", background: "var(--panel)" }}
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
                    {opt.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={opt.thumbnail} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <ImageOff size={12} style={{ color: "var(--muted)" }} />
                    )}
                  </div>
                  <span className="min-w-0 flex-1 truncate" style={{ color: "var(--ink)" }}>{opt.name}</span>
                  {opt.via === "gtin" && <Chip tone="ok">GTIN</Chip>}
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
      <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="font-semibold" style={{ color: "var(--ink)" }}>{value}</p>
      {sub && <p className="text-[10px]" style={{ color: "var(--muted)" }}>{sub}</p>}
    </div>
  );
}
