"use client";

import { useState } from "react";
import { CircleCheck, CircleAlert, TriangleAlert } from "lucide-react";
import { priceImpact, impactScale, type SaleResult } from "@/lib/meeting-impact";
import { money } from "@/lib/utils";

export const percent = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";

function MarginChart({
  base,
  match,
  goal,
  color
}: {
  base: SaleResult;
  match: SaleResult;
  goal: number;
  color: string;
}) {
  const [cash, setCash] = useState(false);
  const bars = [base, match].map((r, i) => ({
    label: i ? "Ao igualar" : "Seu preço",
    price: r.price,
    value: cash ? r.contribution : r.margin,
    target: cash ? (Math.round(r.price * 100) * Math.round(goal * 100)) / 1000000 : goal,
    detail: cash ? percent(r.margin) : money(r.contribution),
    color: i ? color : r.contribution < 0 ? "text-danger" : "text-info"
  }));
  const scale = impactScale(bars.flatMap((b) => [b.value, b.target]));
  const format = cash ? money : percent;
  return (
    <figure className="space-y-4" aria-label="Sua margem nos dois preços">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Medida do gráfico"
          className="inline-flex rounded-full bg-panel-inset p-1"
        >
          {["Margem", "Sobra em R$"].map((title, i) => (
            <button
              key={title}
              type="button"
              aria-pressed={cash === !!i}
              onClick={() => setCash(!!i)}
              className={
                "focus-ring min-h-9 rounded-full px-3 text-sm font-medium " +
                (cash === !!i ? "bg-panel text-ink shadow-soft" : "text-muted hover:text-ink")
              }
            >
              {title}
            </button>
          ))}
        </div>
        <span className="flex items-center gap-2 text-xs text-muted">
          <span aria-hidden className="h-4 border-l-2 border-dashed border-ink" />
          Meta de {goal.toLocaleString("pt-BR")}%
        </span>
      </div>
      {bars.map((b) => {
        const end = scale.at(b.value);
        return (
          <div key={b.label} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm text-muted">
                {b.label} <b className="ml-1 whitespace-nowrap font-semibold text-ink">{money(b.price)}</b>
              </span>
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm text-muted">
                  <span className="sr-only">{cash ? "Margem " : "Sobra "}</span>
                  {b.detail}
                </span>
                <strong className={"whitespace-nowrap text-xl font-semibold tracking-tight " + b.color}>
                  {format(b.value)}
                </strong>
              </span>
            </div>
            <div aria-hidden className="relative h-4 rounded-full bg-line">
              <div
                className={"absolute inset-y-0 rounded-full bg-current " + b.color}
                style={{ left: Math.min(scale.zero, end) + "%", width: Math.abs(end - scale.zero) + "%" }}
              />
              {scale.zero > 0 && (
                <div
                  className="absolute -inset-y-1 border-l border-muted"
                  style={{ left: scale.zero + "%" }}
                />
              )}
              <div
                data-goal={b.target}
                className="absolute -inset-y-1 -translate-x-1/2 border-l-2 border-dashed border-ink"
                style={{ left: scale.at(b.target) + "%" }}
              />
            </div>
            {cash && <p className="text-right text-xs text-muted">Meta em reais · {money(b.target)}</p>}
          </div>
        );
      })}
    </figure>
  );
}

export function MeetingImpact({
  base,
  match,
  goal,
  caution
}: {
  base: SaleResult;
  match: SaleResult;
  goal: number;
  caution?: string;
}) {
  const { state, extraVolume, delta } = priceImpact(base, match);
  const target = goal.toLocaleString("pt-BR") + "%";
  const same = base.price === match.price;
  const color = state === "loss" ? "text-danger" : state === "meets" ? "text-green-text" : "text-warn";
  const Icon = caution || state === "loss" ? TriangleAlert : state === "meets" ? CircleCheck : CircleAlert;
  const title = {
    loss: "O preço não cobre os custos variáveis",
    even: "O preço só cobre os custos variáveis",
    below: "A margem fica abaixo da meta de " + target,
    meets: same
      ? "Seu preço já é igual e atinge a meta de " + target
      : match.price > base.price && base.status === "Atinge a meta"
        ? "Você já cobra menos e atinge a meta de " + target
        : "Dá para igualar e atingir a meta de " + target
  }[state];
  const more =
    extraVolume == null
      ? ""
      : extraVolume < 1
        ? "menos de 1%"
        : "cerca de " + Math.round(extraVolume).toLocaleString("pt-BR") + "%";
  return (
    <div className="space-y-5">
      <div aria-live="polite" aria-atomic className="space-y-1.5">
        <h3
          className={
            "flex items-start gap-2 text-xl font-semibold leading-tight tracking-tight " +
            (caution ? "text-warn" : color)
          }
        >
          <Icon className="mt-0.5 shrink-0" size={21} aria-hidden />
          {caution ? "Confira se os produtos são equivalentes" : title}
        </h3>
        {caution && <p className="text-sm">{caution}. Os valores abaixo simulam uma venda do seu produto.</p>}
        <p className="text-sm leading-relaxed text-muted">
          A {money(match.price)}, {state === "loss" ? "faltam" : "sobram"}{" "}
          <strong className="text-ink">{money(Math.abs(match.contribution))}</strong> por venda
          {Math.abs(delta) >= 0.005 && (
            <>
              {" "}
              · cerca de {money(Math.abs(delta))} a {delta < 0 ? "menos" : "mais"}
            </>
          )}
          .
        </p>
      </div>
      <MarginChart base={base} match={match} goal={goal} color={color} />
      {!caution && (state !== "meets" || more || match.price !== base.price) && (
        <div className="rounded-control bg-panel-inset px-4 py-3 text-sm leading-relaxed">
          {state === "loss" || state === "even" ? (
            <>
              Vender mais a esse preço{" "}
              {state === "loss" ? "aumenta a perda" : "não ajuda a pagar as despesas fixas"}.
            </>
          ) : more ? (
            <>
              <strong>{match.price < base.price ? "O desconto compensa?" : "E a sobra total?"}</strong> Para
              manter a mesma sobra total, você precisaria vender <strong>{more} mais unidades</strong>. Acima
              disso, a sobra total aumenta se os custos por unidade se mantiverem.
            </>
          ) : state === "meets" ? (
            <>
              Seu preço é{" "}
              <strong>
                {money(Math.abs(match.price - base.price))} {match.price > base.price ? "menor" : "maior"}
              </strong>{" "}
              que o do concorrente.
            </>
          ) : null}
          {state === "below" && match.maxCost == null && (
            <p>Mesmo zerando o custo do produto, as outras despesas impedem atingir a meta.</p>
          )}
          {state !== "meets" && match.maxCost != null && (
            <p>
              Para atingir {target} a esse preço, o produto pode custar até{" "}
              <strong>{money(match.maxCost)}</strong>, mantendo os demais custos.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
