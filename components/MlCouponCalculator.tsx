"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import { money, parseBrazilianNumber } from "@/lib/utils";
import type { PricingDecisionResult } from "@/components/PricingDecisionTable";

const labels = {
  discount: "Aplicar desconto",
  inverse: "Preço antes do desconto",
  price: "Preço alvo",
  margin: "Margem alvo"
};
type Mode = keyof typeof labels;
type Quote = {
  suggestedPrice: number | null;
  netMarginPercent: number | null;
  netProfit: number | null;
  listingTypeId: string;
  missingContext?: string | null;
};

const percent = (value: number) => value.toFixed(2).replace(".", ",") + "%";

export function MlCouponCalculator({
  result, simulatedPrice, quick = false
}: {
  result: PricingDecisionResult;
  simulatedPrice?: number | null;
  quick?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(quick ? "discount" : "price");
  const [input, setInput] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const price = simulatedPrice ?? result.suggestedPrice;

  function clear() {
    active.current?.abort();
    active.current = null;
    setQuote(null);
    setError("");
    setLoading(false);
  }

  useEffect(() => {
    clear();
    return () => active.current?.abort();
  }, [result.id, result.cost, result.listingTypeId, result.buyerFreeShipping, price]);

  if (price == null || price <= 0) {
    return <p className="my-3 text-sm text-[var(--muted)]">Gere um preço para este produto antes de calcular o cupom.</p>;
  }

  const isMargin = mode === "margin";
  const inverse = mode === "inverse";
  const byPercent = inverse || mode === "discount";
  const value = /^\d+([.,]\d{1,2})?$/.test(input.trim()) ? parseBrazilianNumber(input) : null;
  const valid = value != null && (mode === "price" ? value > 0 && value <= price : value >= 0 && value < 100);
  const base = Math.round(price * 100);
  const target = valid && value != null ? Math.round(value * 100) : null;
  // Trabalhar em centavos. Na conta inversa, arredondar para cima preserva o preço final.
  const regular = inverse && target != null ? Math.ceil(base * 10000 / (10000 - target)) : base;
  const final = isMargin ? (quote?.suggestedPrice == null ? null : Math.round(quote.suggestedPrice * 100))
    : target == null ? null : mode === "price" ? target : Math.round(regular * (10000 - target) / 10000);
  const canSimulate = final != null && final > 0 && final <= regular;
  const below = quote?.netMarginPercent != null && result.desiredMarginPercent != null &&
    quote.netMarginPercent < result.desiredMarginPercent;

  async function check() {
    if (!valid || (!isMargin && !canSimulate)) return;
    clear();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    try {
      const response = await fetch(`/api/pricing/results/${result.id}/${isMargin ? "coupon" : "simulate"}`, {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(isMargin ? { desiredMarginPercent: value, listingTypeId: result.listingTypeId } : { price: final! / 100 }),
          buyerFreeShipping: result.buyerFreeShipping
        })
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      const scenario: Quote | undefined = isMargin ? data?.scenario :
        data?.scenarios?.find((s: Quote) => s.listingTypeId === result.listingTypeId);
      if (!response.ok || !data?.ok || scenario?.suggestedPrice == null ||
          (!isMargin && Math.round(scenario.suggestedPrice * 100) !== final)) {
        throw new Error(data?.error || scenario?.missingContext || "Não foi possível cotar o preço final.");
      }
      setQuote(scenario);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Cotação indisponível.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const modes: Mode[] = quick ? ["discount", "inverse", "margin", "price"] : ["price", "margin"];
  return (
    <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--panel-inset)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{quick ? "Simular promoção" : "Calculadora de cupom"}</p>
        <div className="flex flex-wrap gap-1 rounded-md border border-[var(--line-neutral)] p-0.5">
          {modes.map((key) => (
            <button key={key} type="button" aria-pressed={mode === key}
              className="focus-ring rounded px-2.5 py-1.5 text-xs font-semibold"
              style={{ background: mode === key ? "var(--ink)" : "transparent", color: mode === key ? "var(--panel)" : "var(--muted)" }}
              onClick={() => { if (key !== mode) { clear(); setMode(key); setInput(""); } }}>
              {labels[key]}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3 text-sm tabular-nums">
        <label className="text-xs font-medium text-[var(--muted)]">
          {byPercent ? "Desconto %" : isMargin ? "Margem final desejada %" : "Preço final desejado R$"}
          <Input aria-label={byPercent ? "Desconto em porcentagem" : isMargin ? "Margem final desejada" : "Preço final desejado"}
            inputMode="decimal" className="mt-1 block h-9 w-36" value={input} placeholder={byPercent ? "Ex. 10" : ""}
            onChange={(e) => { clear(); setInput(e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void check(); } }}
            onBlur={!quick && isMargin ? () => void check() : undefined} />
        </label>
        <Metric name={inverse ? "Preço final desejado" : price === result.suggestedPrice ? "Preço recomendado" : "Preço simulado"} value={money(price)} />
        {canSimulate && <>
          <Metric name={inverse ? "Preço de referência" : "Preço final"} value={money((inverse ? regular : final) / 100)} />
          <Metric name="Desconto em reais" value={money((regular - final) / 100)} />
          {!byPercent && <Metric name="Desconto" value={percent(Math.floor((regular - final) * 10000 / regular) / 100)} />}
        </>}
        {quick && <Button type="button" variant="secondary" className="h-9" disabled={loading || !valid || (!isMargin && !canSimulate)}
          onClick={() => void check()}>{loading ? "Calculando…" : isMargin ? "Calcular desconto" : "Conferir margem"}</Button>}
      </div>
      {input && (!valid || final === 0) && <p role="alert" className="mt-3 text-xs text-[var(--warn)]">
        {mode === "price" ? "Informe um preço positivo até o valor de tabela." : "Use de 0 a 99,99% e mantenha o preço final acima de zero."}
      </p>}
      {final != null && final > regular && <p className="mt-3 text-sm text-[var(--warn)]">O preço atual já está abaixo do necessário para a margem desejada.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--warn)]">{error}</p>}
      {loading && !quick && <p role="status">Calculando…</p>}
      {quote && canSimulate && <div role="status" className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--line)] pt-3 text-sm">
        <Metric name="Lucro com desconto" value={quote.netProfit == null ? "—" : money(quote.netProfit)} />
        <Metric name="Margem final" value={quote.netMarginPercent == null ? "—" : percent(quote.netMarginPercent)} />
        {result.desiredMarginPercent != null && quote.netMarginPercent != null &&
          <span style={{color: below ? "var(--warn)" : "var(--ok)"}}>{below ? "Abaixo da meta de " : "Atinge a meta de "}{percent(result.desiredMarginPercent)}</span>}
      </div>}
      {quick && <p className="mt-3 text-xs text-[var(--muted)]">
        {inverse ? "O preço de referência considera o valor que você quer manter depois do desconto. " : ""}
        Simulação sobre o preço final. Nenhum valor é salvo ou enviado ao Bling.
      </p>}
    </div>
  );
}

function Metric({ name, value }: { name: string; value: string }) {
  return <div><p className="text-xs text-[var(--muted)]">{name}</p><strong className="block pt-1 tabular-nums">{value}</strong></div>;
}
