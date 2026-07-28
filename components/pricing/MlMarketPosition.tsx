"use client";

import type {
  PricingCompetitorSelectionData,
  PricingCompetitorSetData
} from "@/components/PricingCompetitorSetPanel";
import { Button } from "@/components/ui";
import { money } from "@/lib/utils";

export type MlMarketPositionData = {
  count: number;
  min: number | null;
  average: number | null;
  max: number | null;
  difference: number | null;
  differencePercent: number | null;
  comparison: "above" | "below" | "equal" | "unavailable";
};

export function deriveMlMarketPosition(
  simulatedPrice: number | null,
  selections: PricingCompetitorSelectionData[]
): MlMarketPositionData {
  const prices = selections.flatMap((selection) =>
    selection.isActive &&
    selection.lastCapturedPrice != null &&
    Number.isFinite(selection.lastCapturedPrice)
      ? [selection.lastCapturedPrice]
      : []
  );
  if (!prices.length) {
    return {
      count: 0,
      min: null,
      average: null,
      max: null,
      difference: null,
      differencePercent: null,
      comparison: "unavailable"
    };
  }
  const rawAverage =
    prices.reduce((total, price) => total + price, 0) / prices.length;
  const average = roundMoney(rawAverage);
  const hasPrice = simulatedPrice != null && Number.isFinite(simulatedPrice);
  const rawDifference = hasPrice ? simulatedPrice - rawAverage : null;
  const difference = rawDifference == null ? null : roundMoney(rawDifference);
  const differencePercent = rawDifference == null || rawAverage === 0
    ? null
    : roundMoney(rawDifference / rawAverage * 100);
  return {
    count: prices.length,
    min: Math.min(...prices),
    average,
    max: Math.max(...prices),
    difference,
    differencePercent,
    comparison: rawDifference == null
      ? "unavailable"
      : Math.abs(rawDifference) <= 0.01
        ? "equal"
        : rawDifference > 0
          ? "above"
          : "below"
  };
}

export function MlMarketPosition({
  simulatedPrice,
  competitorSet,
  onReview
}: {
  simulatedPrice: number | null;
  competitorSet: PricingCompetitorSetData;
  onReview(): void;
}) {
  const position = deriveMlMarketPosition(
    simulatedPrice,
    competitorSet.selections
  );
  const comparison = position.difference == null
    ? "Informe um preço para comparar com o mercado"
    : position.comparison === "equal"
      ? "Na média do mercado"
      : `${money(Math.abs(position.difference))} ${
        position.comparison === "above" ? "acima" : "abaixo"
      } da média`;

  return (
    <section
      className="rounded-card border p-4"
      style={{ borderColor: "var(--line)", background: "var(--panel-inset)" }}
      aria-labelledby="ml-market-position-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 id="ml-market-position-title" className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
            Posição de mercado
          </h4>
          {position.count ? (
            <>
              <p className="mt-1 font-medium tabular-nums" style={{ color: "var(--ink)" }}>
                {comparison}
              </p>
              <p className="mt-1 text-xs tabular-nums" style={{ color: "var(--muted)" }}>
                {money(position.min)} — {money(position.max)}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Nenhum concorrente com preço capturado
            </p>
          )}
        </div>
        <Button variant="secondary" className="h-9 px-3" onClick={onReview}>
          Ver concorrentes ({position.count})
        </Button>
      </div>
    </section>
  );
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
