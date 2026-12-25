"use client";

import { useState } from "react";
import { ChevronDown, Megaphone } from "lucide-react";
import { hundredths } from "@/lib/sales-viability";
import { Button, Input } from "./ui";

const presets = ["0", "5", "10", "15"];

export function MeetingAdvertising({
  rate,
  change,
  children
}: {
  rate: string | null;
  change: (rate: string) => void;
  children?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const custom = rate !== null && !presets.includes(rate);
  const points = hundredths(draft ?? "");
  const valid = points >= 0 && points <= 10000;
  const choice =
    "focus-ring min-h-9 rounded-lg border border-line px-2 sm:px-3 text-sm font-medium hover:bg-panel-inset aria-pressed:border-accent aria-pressed:bg-[rgb(var(--accent-rgb)/.08)] aria-pressed:text-green-text";
  function apply(value: string) {
    change(value);
    setDraft(null);
  }
  return (
    <section aria-label="Publicidade da reunião" className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        {children}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            setDraft(null);
            setExpanded(!expanded);
          }}
          className="focus-ring inline-flex min-h-10 items-center justify-center gap-2 rounded-control border border-line bg-panel px-3 text-sm font-medium hover:bg-panel-inset"
        >
          <Megaphone aria-hidden size={16} className={rate === "0" ? "text-muted" : "text-green-text"} />
          {rate === null
            ? "Publicidade por produto"
            : rate === "0"
              ? "Simular investimento em publicidade"
              : "Publicidade simulada · " + rate + "%"}
          {rate === "0" && (
            <span aria-hidden className="text-xs text-muted">
              0%
            </span>
          )}
          <ChevronDown aria-hidden size={15} className={expanded ? "rotate-180" : ""} />
        </button>
      </div>
      {expanded && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-panel p-3 sm:px-4">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-sm font-medium">Parcela do faturamento destinada à publicidade</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {rate === null
                ? "Este arquivo tem percentuais por produto. Escolha um valor para substituir todos."
                : "A simulação vale para todos os produtos e canais. Os preços de venda continuam iguais."}
            </p>
          </div>
          <div
            className="flex flex-wrap items-center gap-1 sm:gap-1.5"
            role="group"
            aria-label="Percentual do faturamento"
          >
            {presets.map((value) => (
              <button
                type="button"
                className={choice}
                key={value}
                aria-pressed={rate === value}
                onClick={() => apply(value)}
              >
                {value}%
              </button>
            ))}
            <button
              type="button"
              className={choice}
              aria-pressed={custom}
              aria-expanded={draft !== null}
              onClick={() => setDraft(draft === null ? (custom ? rate : "") : null)}
            >
              Personalizado
            </button>
          </div>
          {draft !== null && (
            <form
              className="flex w-full flex-wrap items-center justify-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (valid) apply(String(points / 100).replace(".", ","));
              }}
            >
              {draft && !valid && (
                <span className="text-xs text-warn" role="alert">
                  Use de 0 a 100 com até duas casas decimais.
                </span>
              )}
              <label className="flex items-center gap-1.5 text-sm">
                <Input
                  autoFocus
                  aria-label="Publicidade personalizada (%)"
                  className="w-24"
                  inputMode="decimal"
                  placeholder="7,5"
                  maxLength={8}
                  aria-invalid={!!draft && !valid}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                %
              </label>
              <Button type="submit" disabled={!valid}>
                Aplicar
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
