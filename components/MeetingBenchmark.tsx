"use client";

import { useId } from "react";
import { ChevronDown, ChevronRight, CircleAlert, CircleCheck, Info, Package, TrendingUp } from "lucide-react";
import { benchmark } from "@/lib/meeting-benchmark";
import type { Analysis } from "@/lib/meeting-project";
import { priceInReais, type Offer } from "@/lib/sales-meeting";
import { hundredths } from "@/lib/sales-viability";
import { money } from "@/lib/utils";
import { percent } from "./MeetingImpact";
import { OfferPhoto } from "./MeetingOffers";
import type { useCheckedPrices } from "./MeetingQuotes";

type Summary = NonNullable<ReturnType<typeof benchmark>["stats"]>;
export type BenchmarkProps = {
  checked: ReturnType<typeof useCheckedPrices>;
  setSample?: (changes: Map<Offer, boolean>) => void;
};

function position(own: number, { mean, count }: Summary) {
  const reference = count === 1 ? "do anúncio selecionado" : "da média dos " + count + " anúncios";
  const cents = Math.round(own * 100) - Math.round(mean * 100);
  if (!cents)
    return count === 1
      ? "Seu preço é igual ao do anúncio."
      : "Seu preço está na média dos " + count + " anúncios.";
  return (
    "Seu preço está " + money(Math.abs(cents) / 100) + (cents < 0 ? " abaixo " : " acima ") + reference + "."
  );
}

function headline(stats: Summary, result: Analysis["result"], meets: boolean) {
  if (!result) return "Complete a simulação para ver sua margem";
  if (result.status === "Prejuízo") return "Seu preço gera prejuízo";
  if (!meets) return "Sua margem está abaixo da meta";
  if (stats.pending) return "Seu preço atinge a meta";
  if (!stats.meets) return "Nenhum preço selecionado atinge a meta";
  if (result.price > stats.mean) return "Seu preço atinge a meta";
  return "Há margem para competir";
}

function priceChange(delta: number | null, meets: boolean, goal: string, pending: boolean) {
  const label = "Desconto possível";
  if (delta == null)
    return {
      label,
      amount: pending ? "Cotando…" : "—",
      note: pending
        ? "Conferindo o preço para a meta de " + goal + "."
        : "Preço para a meta de " + goal + " indisponível."
    };
  if (delta < 0)
    return {
      label: "Aumento necessário",
      amount: money(-delta / 100),
      note: "Com esse aumento, você atinge a meta de " + goal + "."
    };
  // Uma tarifa pode mudar de faixa entre o preço atual e a meta.
  if (!meets)
    return { label, amount: "—", note: "Confira a faixa de tarifas para atingir a meta de " + goal + "." };
  return {
    label,
    amount: money(delta / 100),
    note: delta
      ? "Com esse desconto, você mantém a meta de " + goal + "."
      : "Seu preço já está no limite da meta de " + goal + "."
  };
}

function PriceSummary({
  analysis: a,
  checked,
  stats
}: BenchmarkProps & { analysis: Analysis; stats: Summary }) {
  const own = priceInReais(a.scenario.price);
  const { result } = a;
  const goal = (hundredths(a.scenario.goal) / 100).toLocaleString("pt-BR") + "%";
  const meets =
    result?.status === "Atinge a meta" ||
    (result?.status === "Equilíbrio" && hundredths(a.scenario.goal) === 0);
  const loss = result?.status === "Prejuízo";
  const target = result && checked.target;
  const delta = target != null && own != null ? Math.round(own * 100) - Math.round(target * 100) : null;
  const change = priceChange(delta, meets, goal, checked.pending);
  const prices = [
    { label: "Seu preço", value: own, color: "bg-accent" },
    {
      label: stats.count === 1 ? "Preço do concorrente" : "Média dos concorrentes",
      value: stats.mean,
      color: "bg-info"
    },
    { label: "Preço para " + goal + " de margem", value: target, color: "bg-warn" }
  ];
  const max = Math.max(...prices.map((p) => p.value ?? 0));
  const Icon =
    !result || stats.pending || (meets && result.price > stats.mean)
      ? Info
      : meets && stats.meets
        ? CircleCheck
        : CircleAlert;
  return (
    <>
      <div aria-live="polite" aria-atomic>
        <h3 className="flex items-start gap-2.5 text-[clamp(1.125rem,5.4cqw,1.625rem)] font-semibold leading-tight tracking-tight">
          <Icon
            aria-hidden
            className={
              "mt-[.1em] size-[1.05em] shrink-0 " +
              (Icon === Info
                ? "text-muted"
                : Icon === CircleCheck
                  ? "text-green-text"
                  : loss
                    ? "text-danger"
                    : "text-warn")
            }
          />
          {headline(stats, result, meets)}
        </h3>
        {own != null && <p className="mt-1.5 text-muted">{position(own, stats)}</p>}
      </div>
      {result && (
        <div className="rounded-control bg-panel-inset px-2 py-4 text-center">
          <dl className="flex flex-wrap justify-center gap-y-3 divide-x divide-line text-[clamp(.75rem,3.4cqw,.875rem)]">
            <div className="flex flex-1 flex-col justify-end px-2">
              <dt className="text-muted">Sua margem</dt>
              <dd
                className={
                  "mt-1 text-[clamp(1.25rem,6.4cqw,2rem)] font-bold leading-tight tracking-tight " +
                  (meets ? "text-green-text" : loss ? "text-danger" : "text-warn")
                }
              >
                {percent(result.margin)}
              </dd>
            </div>
            <div className="flex flex-1 flex-col justify-end px-2">
              <dt className="text-muted">{change.label}</dt>
              <dd className="mt-1 text-[clamp(1.25rem,6.4cqw,2rem)] font-bold leading-tight tracking-tight">
                {change.amount}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[13px] leading-snug text-muted">{change.note}</p>
          {checked.failed && target == null && (
            <button type="button" className="focus-ring mt-2 underline" onClick={checked.retry}>
              Tentar novamente
            </button>
          )}
        </div>
      )}
      <figure className="space-y-4">
        <figcaption className="text-base font-semibold">Comparação de preços</figcaption>
        {prices.map(
          ({ label, value, color }) =>
            value != null && (
              <div key={label}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
                  <span>{label}</span>
                  <strong className="text-base font-semibold">{money(value)}</strong>
                </div>
                <div aria-hidden className="h-2.5 rounded-full bg-line">
                  <div
                    className={"h-full rounded-full " + color}
                    style={{ width: (94 * value) / max + "%" }}
                  />
                </div>
              </div>
            )
        )}
      </figure>
    </>
  );
}

export function MeetingBenchmark({
  analysis: a,
  checked,
  setSample,
  detail,
  expanded,
  setExpanded
}: BenchmarkProps & {
  analysis: Analysis;
  detail: (offer: Offer) => void;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
}) {
  const { rows, stats } = benchmark(a);
  const id = useId();
  const warnings = stats?.warnings ?? 0;
  const all = rows.every((r) => r.included);
  const hasWarnings = rows.some((row) => row.warning);
  const photos = rows.filter((r) => r.card.thumbnail).slice(0, 3);
  const preliminary = stats && (warnings > 0 || stats.pending > 0 || stats.count === 1 || !a.result);
  return (
    <section aria-label="Comparação de mercado" className="space-y-5 [container-type:inline-size]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <TrendingUp aria-hidden size={21} /> Concorrência
        </h2>
        {preliminary && (
          <span className="rounded-md border border-warn px-2 py-1 text-xs font-medium text-warn">
            Análise preliminar
          </span>
        )}
      </div>
      {stats ? (
        <PriceSummary analysis={a} checked={checked} stats={stats} />
      ) : (
        <p role="status" className="text-muted">
          Selecione anúncios para comparar os preços e a margem.
        </p>
      )}
      <div className="space-y-3 border-t border-line pt-4">
        {warnings > 0 && stats && (
          <p className="flex items-start gap-2 text-[13px] text-warn">
            <Info aria-hidden size={17} className="mt-0.5 shrink-0" />
            {stats.count === 1
              ? "O anúncio selecionado pode ser de outro produto."
              : warnings +
                " dos " +
                stats.count +
                " anúncios " +
                (warnings === 1 ? "pode ser de outro produto." : "podem ser de produtos diferentes.")}
          </p>
        )}
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          className="focus-ring flex min-h-14 w-full items-center justify-between gap-2 rounded-control border border-muted px-3 py-2 font-semibold hover:bg-panel-inset"
          onClick={() => setExpanded(!expanded)}
        >
          {photos.length > 0 && (
            <span aria-hidden className="flex -space-x-2">
              {photos.map(({ card }, i) => (
                <img
                  key={card.thumbnail + "-" + i}
                  alt=""
                  src={card.thumbnail}
                  referrerPolicy="no-referrer"
                  className="size-[clamp(1.5rem,8cqw,2.5rem)] rounded-full border-2 border-panel bg-[var(--meeting-photo)] object-cover"
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                  }}
                />
              ))}
            </span>
          )}
          <span className="flex-1">
            {expanded ? "Ocultar concorrentes" : "Ver os " + rows.length + " concorrentes"}
          </span>
          <ChevronDown aria-hidden size={19} className={expanded ? "rotate-180" : ""} />
        </button>
        <div id={id} hidden={!expanded} className="space-y-3">
          {stats && stats.count > 1 && (
            <div className="rounded-control bg-panel-inset px-3 py-2.5 text-xs text-muted">
              Mediana {money(stats.median)} · De {money(stats.min)} a {money(stats.max)}
              <p className="mt-1">
                {stats.pending
                  ? stats.pending + " preços sem cotação."
                  : stats.meets +
                    " de " +
                    stats.count +
                    " preços " +
                    (stats.meets === 1 ? "atinge" : "atingem") +
                    " a meta."}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted">
            <span>
              {stats?.count ?? 0} de {rows.length} na análise
            </span>
            {setSample && (
              <button
                type="button"
                className="focus-ring min-h-8 text-ink underline underline-offset-2"
                onClick={() =>
                  setSample(new Map(rows.map((row) => [row.card, !all || (hasWarnings && !row.warning)])))
                }
              >
                {!all ? "Usar todos" : hasWarnings ? "Retirar divergentes" : "Desmarcar todos"}
              </button>
            )}
          </div>
          <p className="text-xs text-muted">
            Veja sua margem ao igualar cada preço. Abra um anúncio para simular.
          </p>
          <ul className="divide-y divide-line">
            {rows.map(({ card, price, result, included, warning }, index) => (
              <li key={card.url ?? index} className="flex items-center gap-1.5 py-1">
                {setSample && (
                  <label className="flex min-h-11 w-6 shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      className="focus-ring size-4 accent-accent"
                      checked={included}
                      aria-label={"Usar na análise · " + card.title}
                      onChange={(e) => setSample(new Map([[card, e.target.checked]]))}
                    />
                  </label>
                )}
                {card.thumbnail ? (
                  <OfferPhoto offer={card} small />
                ) : (
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-panel-inset text-muted">
                    <Package aria-hidden size={17} />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => detail(card)}
                  className="focus-ring flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-md p-1 text-left hover:bg-panel-inset"
                >
                  <span className="min-w-0 flex-1">
                    <span className="meeting-benchmark-label flex items-baseline gap-2">
                      <span
                        className={"min-w-0 flex-1 truncate text-[13px] " + (included ? "" : "text-muted")}
                      >
                        {card.title || "Anúncio"}
                      </span>
                      <span className="whitespace-nowrap font-semibold">{money(price)}</span>
                      <span
                        className={
                          "min-w-[4.25rem] text-right font-medium " +
                          (!result
                            ? "text-muted"
                            : result.status === "Prejuízo"
                              ? "text-danger"
                              : result.status === "Atinge a meta"
                                ? "text-green-text"
                                : "text-warn")
                        }
                      >
                        {result ? percent(result.margin) : "—"}
                      </span>
                    </span>
                    {warning && (
                      <span className={"block text-xs " + (included ? "text-warn" : "text-muted")}>
                        {warning}
                      </span>
                    )}
                  </span>
                  <ChevronRight aria-hidden size={14} className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
