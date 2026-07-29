"use client";

import { ImageOff } from "lucide-react";
import type { KeyboardEvent } from "react";

import { Chip } from "@/components/hud";
import type { PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";
import { fromJsonString } from "@/lib/json";
import { money } from "@/lib/utils";

type PricingProductListProps = {
  results: PricingWorkspaceResult[];
  selectedResultId: string | null;
  onSelect(resultId: string): void;
};

export function PricingProductList({
  results,
  selectedResultId,
  onSelect
}: PricingProductListProps) {
  function moveFocus(
    event: KeyboardEvent<HTMLDivElement>,
    direction: -1 | 1
  ) {
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button")
    );
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIndex < 0) return;
    event.preventDefault();
    const nextIndex = Math.min(
      buttons.length - 1,
      Math.max(0, currentIndex + direction)
    );
    buttons[nextIndex]?.focus();
  }

  if (!results.length) {
    return (
      <p className="px-4 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>
        Nenhum produto encontrado neste filtro.
      </p>
    );
  }

  return (
    <div
      className="max-h-80 divide-y overflow-y-auto lg:max-h-[calc(100vh-12rem)]"
      style={{ borderColor: "var(--line)" }}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") moveFocus(event, 1);
        if (event.key === "ArrowUp") moveFocus(event, -1);
      }}
    >
      {results.map((result) => {
        const selected = result.id === selectedResultId;
        const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0];
        return (
          <button
            key={result.id}
            type="button"
            aria-label={`Revisar ${result.productName}`}
            aria-current={selected ? "true" : undefined}
            onClick={() => onSelect(result.id)}
            className="focus-ring flex w-full items-start gap-3 px-4 py-3 text-left transition-colors"
            style={{
              background: selected ? "var(--panel-inset)" : "transparent"
            }}
          >
            <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md" style={{ background: "var(--line)" }}>
              {thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnail} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full items-center justify-center"><ImageOff size={16} style={{ color: "var(--muted)" }} /></span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {result.productName}
              </span>
              <span className="mt-1 block truncate text-xs" style={{ color: "var(--muted)" }}>
                {result.sku ? `SKU ${result.sku}` : "Sem SKU"}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-sm font-semibold tabular-nums" style={{ color: "var(--ink)" }}>
                {money(result.suggestedPrice)}
              </span>
              {result.variationCount > 0 && (
                <Chip tone="muted">
                  {result.variationCount} {result.variationCount === 1 ? "variação" : "variações"}
                </Chip>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
