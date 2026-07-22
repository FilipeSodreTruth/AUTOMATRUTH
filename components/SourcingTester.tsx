"use client";

import { useState } from "react";
import { ImageOff, Loader2, Search } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { Chip, Score } from "@/components/hud";
import { scoreTone, type Tone } from "@/lib/hud";

type Analysis = {
  inputName: string;
  cost: number | null;
  matched: boolean;
  matchConfidence: "alta" | "media" | "baixa";
  catalogProductId: string | null;
  productName: string | null;
  productImage: string | null;
  categoryName: string | null;
  permalink: string | null;
  competitors: number;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  freeShippingCount: number;
  soldTotal: number;
  soldMax: number;
  highlightPosition: number | null;
  feeClassic: number | null;
  feePremium: number | null;
  netClassic: number | null;
  marginPct: number | null;
  trendsMatch: boolean;
  trends: string[];
  hasData: boolean;
  candidates: string[];
  demandScore: number;
  competitionScore: number;
  marginScore: number;
  score: number;
  verdict: "otima" | "boa" | "razoavel" | "fraca" | "sem_dados";
  notes: string[];
};

const money = (n: number | null | undefined) => (n == null ? "—" : `R$ ${n.toFixed(2)}`);

const VERDICT: Record<Analysis["verdict"], { label: string; tone: Tone }> = {
  otima: { label: "Ótima oportunidade", tone: "ok" },
  boa: { label: "Boa", tone: "ok" },
  razoavel: { label: "Razoável", tone: "warn" },
  fraca: { label: "Fraca", tone: "danger" },
  sem_dados: { label: "Sem dados suficientes", tone: "muted" }
};

const CONF: Record<Analysis["matchConfidence"], { label: string; tone: Tone }> = {
  alta: { label: "match: alta confiança", tone: "ok" },
  media: { label: "match: confiança média", tone: "warn" },
  baixa: { label: "match: baixa confiança — confira se é o produto certo", tone: "danger" }
};

const TONE_COLOR: Record<Tone, string> = {
  ok: "var(--ok)",
  warn: "var(--warn)",
  info: "var(--info)",
  danger: "var(--danger)",
  muted: "var(--muted)"
};

export function SourcingTester() {
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Analysis | null>(null);
  const [error, setError] = useState("");

  async function analyze() {
    if (!name.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/sourcing/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), cost: cost.trim() || null })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao analisar.");
      setResult(data.analysis);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao analisar.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Nome do produto</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Apple iPhone 15 128GB" onKeyDown={(e) => e.key === "Enter" && analyze()} />
          </label>
          <label className="w-full sm:w-40">
            <span className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Custo (opcional)</span>
            <Input value={cost} onChange={(e) => setCost(e.target.value)} placeholder="R$ 0,00" onKeyDown={(e) => e.key === "Enter" && analyze()} />
          </label>
          <Button onClick={analyze} disabled={loading || !name.trim()}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Analisar
          </Button>
        </div>
        <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Dica: nome especifico (marca + modelo) casa melhor. Nomes genericos podem cair em acessorios.</p>
        {error && (
          <p className="mt-3 rounded-card px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}>
            {error}
          </p>
        )}
      </Card>

      {result && !result.matched && (
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Chip tone="muted">Nao encontrado</Chip>
          </div>
          <p className="mt-3 text-sm" style={{ color: "var(--ink)" }}>{result.notes[0] ?? `Nao encontrei “${result.inputName}” no catalogo do Mercado Livre.`}</p>
          <CandidatesDebug list={result.candidates} />
        </Card>
      )}

      {result && result.matched && (
        <Card className="p-5">
          {/* Produto casado (confira se e o certo) */}
          <div className="flex items-start gap-4">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
              {result.productImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={result.productImage} alt="" className="h-full w-full object-contain" />
              ) : (
                <ImageOff size={22} style={{ color: "var(--muted)" }} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>Produto encontrado no ML</p>
              <h2 className="font-semibold" style={{ color: "var(--ink)" }}>{result.productName}</h2>
              <p className="text-sm" style={{ color: "var(--muted)" }}>{result.categoryName ?? "categoria nao identificada"}</p>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                {result.permalink && (
                  <a className="font-medium hover:underline" style={{ color: "var(--info)" }} href={result.permalink} target="_blank" rel="noreferrer">
                    Ver no Mercado Livre
                  </a>
                )}
                <span className="font-medium" style={{ color: TONE_COLOR[CONF[result.matchConfidence].tone] }}>{CONF[result.matchConfidence].label}</span>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <Chip tone={VERDICT[result.verdict].tone}>{VERDICT[result.verdict].label}</Chip>
              {result.hasData && (
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                  score <Score value={result.score} />/100
                </p>
              )}
            </div>
          </div>

          {result.hasData ? (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <SubScore
                  label="Demanda"
                  value={result.demandScore}
                  hint={
                    result.soldTotal > 0
                      ? `≈ ${result.soldTotal.toLocaleString("pt-BR")} vendidos${result.highlightPosition ? ` · top ${result.highlightPosition}` : ""}`
                      : result.highlightPosition
                        ? `top ${result.highlightPosition} mais vendidos`
                        : `${result.competitors} concorrentes${result.trendsMatch ? " · em alta" : ""}`
                  }
                />
                <SubScore label="Espaço (concorrência)" value={result.competitionScore} hint={result.competitors <= 15 ? "pouco saturado" : "saturado"} />
                <SubScore label="Margem" value={result.marginScore} hint={result.marginPct != null ? `${result.marginPct.toFixed(0)}% sobre o custo` : "% que sobra após taxas"} />
              </div>

              <div className="mt-5 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <Row
                  label="Vendas (estimativa ML)"
                  value={result.soldTotal > 0 ? `≈ ${result.soldTotal.toLocaleString("pt-BR")} (mais vendido: ${result.soldMax.toLocaleString("pt-BR")})` : "não exposta pela API"}
                />
                <Row label="Concorrentes" value={`${result.competitors}${result.freeShippingCount ? ` (${result.freeShippingCount} c/ frete grátis)` : ""}`} />
                <Row label="Preço (mín / mediana / máx)" value={`${money(result.priceMin)} / ${money(result.priceMedian)} / ${money(result.priceMax)}`} />
                <Row label="Comissão (Clássico / Premium)" value={`${money(result.feeClassic)} / ${money(result.feePremium)}`} />
                <Row label="Sobra após comissão" value={money(result.netClassic)} />
                {result.cost != null && <Row label="Custo informado" value={money(result.cost)} />}
                {result.marginPct != null && <Row label="Margem estimada" value={`${result.marginPct.toFixed(0)}%`} />}
              </div>

              {result.trends.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Buscas em alta na categoria</p>
                  <div className="flex flex-wrap gap-1.5">
                    {result.trends.map((t) => (
                      <Chip key={t} tone="info">{t}</Chip>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div
              className="mt-4 rounded-card border px-4 py-3 text-sm"
              style={{ borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)", background: "color-mix(in srgb, var(--warn) 10%, transparent)", color: "var(--warn)" }}
            >
              {result.notes[0] ?? "Sem concorrentes/preço no catálogo para avaliar."}
            </div>
          )}

          {result.hasData && result.notes.length > 0 && (
            <ul className="mt-4 space-y-0.5 text-xs" style={{ color: "var(--muted)" }}>
              {result.notes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          )}

          <p className="mt-5 text-xs" style={{ color: "var(--muted)" }}>
            Sinais via API do Mercado Livre (heurística — não é número exato de vendas). Score = demanda 40% · espaço de concorrência 25% · margem 35%.
          </p>
          <CandidatesDebug list={result.candidates} />
        </Card>
      )}
    </div>
  );
}

// DEBUG: o que o products/search (catalogo) devolveu - pra diagnosticar match ruim.
function CandidatesDebug({ list }: { list: string[] }) {
  if (!list?.length) return null;
  return (
    <details className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
      <summary className="cursor-pointer select-none" style={{ color: "var(--muted)" }}>Candidatos que o ML retornou ({list.length})</summary>
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
        {list.map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ol>
    </details>
  );
}

function SubScore({ label, value, hint }: { label: string; value: number; hint: string }) {
  const tone = scoreTone(value);
  const color = TONE_COLOR[tone];
  return (
    <div className="rounded-card border p-3" style={{ borderColor: "var(--line)" }}>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>{label}</span>
        <span className="text-lg font-bold" style={{ color: "var(--ink)" }}>{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
      </div>
      <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>{hint}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b py-1.5" style={{ borderColor: "var(--line)" }}>
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <span className="font-medium" style={{ color: "var(--ink)" }}>{value}</span>
    </div>
  );
}
