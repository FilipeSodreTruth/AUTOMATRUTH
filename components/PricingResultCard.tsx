"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui";
import { PricingCompetitorReview } from "@/components/PricingCompetitorReview";
import { money } from "@/lib/utils";

type Result = {
  id: string;
  rowNumber: number | null;
  productName: string;
  categoryName: string | null;
  categoryId: string | null;
  sku: string | null;
  cost: number | null;
  currentPrice: number | null;
  suggestedPrice: number | null;
  competitorAverage: number | null;
  competitorMin: number | null;
  competitorMax: number | null;
  competitorCount: number;
  marketplaceFeePercent: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  desiredMarginPercent: number | null;
  competitivenessStatus: string | null;
  error: string | null;
  status: string;
  competitors: any[];
};

function badgeFor(result: Result) {
  if (result.status === "error" || result.error) return { label: "erro", cls: "bg-red-100 text-red-700" };
  const s = (result.competitivenessStatus || "").toLowerCase();
  if (s.includes("abaixo")) return { label: "competitivo", cls: "bg-emerald-100 text-emerald-700" };
  if (s.includes("acima")) return { label: "acima do mercado", cls: "bg-red-100 text-red-700" };
  if (s.includes("sem")) return { label: "sem concorrente", cls: "bg-slate-100 text-slate-600" };
  if (result.competitivenessStatus) return { label: result.competitivenessStatus, cls: "bg-slate-100 text-slate-600" };
  return { label: "ok", cls: "bg-slate-100 text-slate-600" };
}

function pct(value?: number | null) {
  return typeof value === "number" ? `${value.toFixed(0)}%` : "-";
}

// Custo total numa venda a `price`: comissao (%) + custo fixo + envio.
function feeAt(price: number, feePct: number | null, fixedFee: number | null, shipping: number | null) {
  return (price * (feePct || 0)) / 100 + (fixedFee || 0) + (shipping || 0);
}

// Margem (%) se vender a `price`.
function marginPctAt(price: number, cost: number, feePct: number | null, fixedFee: number | null, shipping: number | null) {
  return ((price - cost - feeAt(price, feePct, fixedFee, shipping)) / price) * 100;
}

export function PricingResultCard({ result }: { result: Result }) {
  const [open, setOpen] = useState(false);
  const badge = badgeFor(result);

  // marketplaceFeeAmount JA inclui o custo fixo (ver pricing-engine), entao NAO
  // subtrair fixedFeeAmount de novo - senao conta a taxa fixa duas vezes.
  const net =
    result.suggestedPrice != null
      ? Number((result.suggestedPrice - (result.marketplaceFeeAmount || 0) - (result.shippingCostAmount || 0)).toFixed(2))
      : null;

  const { competitorMin: min, competitorMax: max } = result;
  const ref = result.suggestedPrice ?? result.currentPrice;
  const markerPct =
    min != null && max != null && max > min && ref != null ? Math.max(2, Math.min(98, ((ref - min) / (max - min)) * 100)) : null;

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-slate-900">{result.productName}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {result.categoryName || result.categoryId || "sem categoria"}
            {result.sku ? ` · SKU ${result.sku}` : ""}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>{badge.label}</span>
      </div>

      {result.error ? (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>
      ) : (
        <>
          {/* Custo -> Sugerido -> Recebe */}
          <div className="mt-3 flex items-center gap-3 text-sm">
            <Cell label="Custo" value={money(result.cost)} />
            <ArrowRight size={15} className="mt-4 shrink-0 text-slate-300" />
            <Cell label="Sugerido" value={money(result.suggestedPrice)} strong />
            <ArrowRight size={15} className="mt-4 shrink-0 text-slate-300" />
            <Cell label="Voce recebe" value={money(net)} tone="text-emerald-700" sub={`margem ${pct(result.desiredMarginPercent)}`} />
          </div>

          {/* Barra de mercado */}
          {min != null && max != null ? (
            <div className="mt-3">
              <div className="relative h-1.5 rounded-full bg-slate-200">
                {markerPct != null && (
                  <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-slate-900" style={{ left: `${markerPct}%` }} />
                )}
              </div>
              <div className="mt-1 flex justify-between text-xs text-slate-500">
                <span>{money(min)}</span>
                <span>mediana {money(result.competitorAverage)}</span>
                <span>{money(max)}</span>
              </div>
              <MarketInsight result={result} />
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400">Sem concorrentes de catalogo.</p>
          )}
        </>
      )}

      <button onClick={() => setOpen((value) => !value)} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {open ? "ocultar detalhes" : "ver mais"}
      </button>

      {open && (
        <div className="mt-2 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-4">
            <Detail label="Preco atual" value={money(result.currentPrice)} />
            <Detail label="Taxa ML" value={`${pct(result.marketplaceFeePercent)} (${money(result.marketplaceFeeAmount)})`} />
            <Detail label="Custo de envio" value={money(result.shippingCostAmount)} />
            <Detail label="Concorrentes" value={String(result.competitorCount)} />
          </div>
          <div className="mt-2">
            <PricingCompetitorReview productResultId={result.id} productName={result.productName} competitors={result.competitors} />
          </div>
        </div>
      )}
    </Card>
  );
}

// Compara o preco sugerido (custo+margem) com o mercado e diz se da pra vender
// competitivo sem furar a margem. Hoje o sugerido ignora os concorrentes.
function MarketInsight({ result }: { result: Result }) {
  const { cost, suggestedPrice, competitorAverage: median, competitorMin: min } = result;
  if (cost == null || suggestedPrice == null || median == null) return null;
  const fee = result.marketplaceFeePercent;
  const fixed = result.fixedFeeAmount;
  const ship = result.shippingCostAmount;

  const aboveMarket = suggestedPrice > median * 1.03;
  const marginAtMedian = marginPctAt(median, cost, fee, fixed, ship);
  const marginAtMin = min != null && min > 0 ? marginPctAt(min, cost, fee, fixed, ship) : null;

  if (aboveMarket) {
    const viable = marginAtMedian > 0;
    return (
      <p className={`mt-2 rounded-md px-2 py-1.5 text-xs ${viable ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"}`}>
        Seu preco de margem ({money(suggestedPrice)}) esta <b>acima da mediana</b> ({money(median)}).{" "}
        {viable
          ? `Vendendo na mediana, sua margem cai p/ ~${marginAtMedian.toFixed(0)}%.`
          : "Na mediana voce teria PREJUIZO - rever custo/margem ou nao vender."}
      </p>
    );
  }
  return (
    <p className="mt-2 rounded-md bg-emerald-50 px-2 py-1.5 text-xs text-emerald-800">
      Competitivo: da pra precificar ate a mediana ({money(median)}, margem ~{marginAtMedian.toFixed(0)}%)
      {marginAtMin != null && marginAtMin > 0 ? ` ou ate o menor (${money(min)}, margem ~${marginAtMin.toFixed(0)}%) p/ ganhar a buy box.` : "."}
    </p>
  );
}

function Cell({ label, value, strong, tone, sub }: { label: string; value: string; strong?: boolean; tone?: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`${strong ? "text-base font-bold" : "font-medium"} ${tone ?? "text-slate-900"}`}>{value}</p>
      {sub && <p className="text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <p>
      <span className="text-slate-400">{label}:</span> <span className="font-medium text-slate-700">{value}</span>
    </p>
  );
}
