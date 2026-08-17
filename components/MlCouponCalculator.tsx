"use client";

import { useState } from "react";
import { Input } from "@/components/ui";
import { money, parseBrazilianNumber } from "@/lib/utils";
import type { PricingDecisionResult } from "@/components/PricingDecisionTable";

type CouponMode = "price" | "margin";

export function MlCouponCalculator({
  result,
  simulatedPrice
}: {
  result: PricingDecisionResult;
  simulatedPrice?: number | null;
}) {
  const [mode, setMode] = useState<CouponMode>("price");
  const [targetInput, setTargetInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [marginFinalPrice, setMarginFinalPrice] = useState<number | null>(null);

  // Reflete o preco de venda editado no simulador (Task/bug: cupom calculava
  // sempre em cima do suggestedPrice original, ignorando ajuste manual do operador).
  const precoTabela = simulatedPrice ?? result.suggestedPrice;

  function switchMode(next: CouponMode) {
    setMode(next);
    setTargetInput("");
    setError("");
    setMarginFinalPrice(null);
  }

  async function resolveFromMargin() {
    const desiredMarginPercent = parseBrazilianNumber(targetInput);
    if (desiredMarginPercent == null) {
      setError("Informe uma margem alvo válida.");
      return;
    }
    setLoading(true);
    setError("");
    setMarginFinalPrice(null);
    try {
      const response = await fetch(`/api/pricing/results/${result.id}/coupon`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          desiredMarginPercent,
          buyerFreeShipping: result.buyerFreeShipping,
          listingTypeId: result.listingTypeId
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || data.scenario?.suggestedPrice == null) {
        throw new Error(
          data.error || data.scenario?.missingContext || "Não foi possível calcular o cupom para essa margem."
        );
      }
      setMarginFinalPrice(data.scenario.suggestedPrice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível calcular o cupom para essa margem.");
    } finally {
      setLoading(false);
    }
  }

  if (precoTabela == null) {
    return (
      <div className="mb-5 border p-4 text-sm" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        Gere um preço para este produto antes de calcular o cupom.
      </div>
    );
  }

  const targetNumber = parseBrazilianNumber(targetInput);
  const finalPrice = mode === "price" ? targetNumber : marginFinalPrice;
  const cupomReais = finalPrice != null ? precoTabela - finalPrice : null;
  const cupomPercent = cupomReais != null ? (cupomReais / precoTabela) * 100 : null;

  return (
    <div className="mb-5 border p-4" style={{ borderColor: "var(--line)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold" style={{ color: "var(--ink)" }}>Calculadora de cupom</p>
        <div className="flex h-9 rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
          <button
            type="button"
            onClick={() => switchMode("price")}
            className="rounded px-3 text-sm font-semibold"
            style={{
              background: mode === "price" ? "var(--ink)" : "transparent",
              color: mode === "price" ? "var(--panel)" : "var(--muted)"
            }}
          >
            Preço alvo
          </button>
          <button
            type="button"
            onClick={() => switchMode("margin")}
            className="rounded px-3 text-sm font-semibold"
            style={{
              background: mode === "margin" ? "var(--ink)" : "transparent",
              color: mode === "margin" ? "var(--panel)" : "var(--muted)"
            }}
          >
            Margem alvo
          </button>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          {mode === "price" ? "Preço final desejado (pós-cupom)" : "Margem final desejada % (pós-cupom)"}
          <Input
            aria-label={mode === "price" ? "Preço final desejado" : "Margem final desejada"}
            className="mt-1 h-9 w-full tabular-nums"
            inputMode="decimal"
            value={targetInput}
            onChange={(event) => {
              setTargetInput(event.target.value);
              setError("");
              if (mode === "margin") setMarginFinalPrice(null);
            }}
            onBlur={mode === "margin" ? () => void resolveFromMargin() : undefined}
          />
        </label>
        <div className="text-xs" style={{ color: "var(--muted)" }}>
          Preço de tabela atual: {" "}
          <span className="font-medium tabular-nums" style={{ color: "var(--ink)" }}>{money(precoTabela)}</span>
        </div>
      </div>
      {loading && <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Calculando...</p>}
      {error && <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>{error}</p>}
      {!loading && !error && cupomReais != null && (
        cupomReais > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Cupom necessário (R$)</p>
              <p className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(cupomReais)}</p>
            </div>
            <div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Cupom necessário (%)</p>
              <p className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{cupomPercent?.toFixed(2)}%</p>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
            O alvo informado já está acima do preço de tabela atual — não é preciso dar cupom.
          </p>
        )
      )}
    </div>
  );
}
