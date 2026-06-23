"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";

type Analysis = {
  inputName: string;
  cost: number | null;
  matched: boolean;
  catalogProductId: string | null;
  productName: string | null;
  categoryName: string | null;
  permalink: string | null;
  competitors: number;
  priceMin: number | null;
  priceMedian: number | null;
  priceMax: number | null;
  freeShippingCount: number;
  feeClassic: number | null;
  feePremium: number | null;
  netClassic: number | null;
  marginPct: number | null;
  trendsMatch: boolean;
  trends: string[];
  demandScore: number;
  competitionScore: number;
  marginScore: number;
  score: number;
  reasons: string[];
};

const money = (n: number | null | undefined) => (n == null ? "-" : `R$ ${n.toFixed(2)}`);

function scoreTone(score: number) {
  if (score >= 70) return "bg-emerald-100 text-emerald-800";
  if (score >= 45) return "bg-amber-100 text-amber-800";
  return "bg-red-100 text-red-800";
}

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
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Nome do produto</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Caderno inteligente grande" onKeyDown={(e) => e.key === "Enter" && analyze()} />
          </label>
          <label className="w-full sm:w-40">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Custo (opcional)</span>
            <Input value={cost} onChange={(e) => setCost(e.target.value)} placeholder="R$ 0,00" onKeyDown={(e) => e.key === "Enter" && analyze()} />
          </label>
          <Button onClick={analyze} disabled={loading || !name.trim()}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Analisar
          </Button>
        </div>
        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
      </Card>

      {result && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-xl ${scoreTone(result.score)}`}>
              <span className="text-3xl font-bold leading-none">{result.score}</span>
              <span className="text-[10px] font-semibold uppercase">score</span>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-slate-900">{result.productName || result.inputName}</h2>
              <p className="text-sm text-slate-500">{result.categoryName ?? "categoria nao identificada"}</p>
              {result.permalink && (
                <a className="text-xs font-medium text-blue-700 hover:underline" href={result.permalink} target="_blank" rel="noreferrer">
                  Ver no Mercado Livre
                </a>
              )}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {result.reasons.map((r, i) => (
                  <span key={i} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">{r}</span>
                ))}
              </div>
            </div>
          </div>

          {result.matched ? (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <SubScore label="Demanda" value={result.demandScore} hint={`${result.competitors} concorrentes${result.trendsMatch ? " · em alta" : ""}`} />
                <SubScore label="Concorrencia (espaco)" value={result.competitionScore} hint={result.competitors <= 15 ? "pouco saturado" : "saturado"} />
                <SubScore label="Margem" value={result.marginScore} hint={result.marginPct != null ? `${result.marginPct.toFixed(0)}% sobre o custo` : "% que sobra apos taxas"} />
              </div>

              <div className="mt-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <Row label="Concorrentes" value={String(result.competitors)} />
                <Row label="Com frete gratis" value={`${result.freeShippingCount} de ${result.competitors}`} />
                <Row label="Preco (min / mediana / max)" value={`${money(result.priceMin)} / ${money(result.priceMedian)} / ${money(result.priceMax)}`} />
                <Row label="Comissao (Classico / Premium)" value={`${money(result.feeClassic)} / ${money(result.feePremium)}`} />
                <Row label="Sobra apos comissao (Classico)" value={money(result.netClassic)} />
                {result.cost != null && <Row label="Custo informado" value={money(result.cost)} />}
                {result.marginPct != null && <Row label="Margem estimada" value={`${result.marginPct.toFixed(0)}%`} />}
              </div>

              {result.trends.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Buscas em alta na categoria</p>
                  <div className="flex flex-wrap gap-1.5">
                    {result.trends.map((t) => (
                      <span key={t} className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs text-blue-700">{t}</span>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="mt-4 text-sm text-slate-600">
              Nao encontrei esse produto no catalogo do Mercado Livre, entao nao da pra medir concorrencia/preco. Tente um nome mais
              especifico (marca + modelo).
            </p>
          )}

          <p className="mt-5 text-xs text-slate-400">
            Sinais via API do Mercado Livre (heuristica - nao e numero exato de vendas). O score pondera demanda (40%), espaco de
            concorrencia (25%) e margem (35%) - pesos ajustaveis depois.
          </p>
        </Card>
      )}
    </div>
  );
}

function SubScore({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-semibold uppercase text-slate-500">{label}</span>
        <span className="text-lg font-bold text-slate-900">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-slate-900" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-1">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium text-slate-900">{value}</span>
    </div>
  );
}
