"use client";

import { useState } from "react";
import { ArrowRight, ChartPie, ChevronDown } from "lucide-react";
import { Panel } from "@/components/hud";
import { marketSample } from "@/lib/meeting-research";
import { shippingLabel, type Product } from "@/lib/meeting-project";
import { compareAt, priceInReais, type PricingInputs } from "@/lib/sales-meeting";
import { hundredths } from "@/lib/sales-viability";
import { money } from "@/lib/utils";
import { percent } from "./MeetingSimulation";
import type { useCheckedPrices } from "./MeetingQuotes";

type Result = NonNullable<ReturnType<typeof compareAt>>;

function Composition({ result, simulated }: { result: Result; simulated: boolean }) {
  const [focus, setFocus] = useState("");
  const [hover, setHover] = useState("");
  const [cost, channel, freight, tax, ...extras] = result.parts;
  const items = [
    { label: "Produto", amount: cost.amount, color: "var(--meeting-product)" },
    { label: "Tarifas", amount: channel.amount, color: "var(--meeting-fees)" },
    { label: "Envio", amount: freight.amount, color: "var(--meeting-shipping)" },
    { label: "Impostos", amount: tax.amount, color: "var(--meeting-tax)" },
    { label: "Adicionais", amount: extras.reduce((a, p) => a + p.amount, 0), color: "var(--meeting-extras)" },
    { label: "Sobra", amount: result.contribution, color: "var(--green-text)" }
  ].filter((p) => p.amount > 0);
  // Se os custos excedem a receita, o círculo representa somente os custos.
  const total = items.reduce((a, p) => a + p.amount, 0);
  const debt = result.contribution < 0;
  const current = items.find((p) => p.label === (hover || focus));
  const center = current ? percent((current.amount / total) * 100) : money(debt ? total : result.price);
  let offset = 0;
  return (
    <div style={{ containerType: "inline-size" }}>
      <div className="meeting-chart">
        <div className="relative mx-auto aspect-square w-full max-w-[150px] sm:max-w-[184px]">
          <svg
            aria-hidden
            viewBox="0 0 120 120"
            className="h-full w-full -rotate-90"
            onMouseLeave={() => setHover("")}
          >
            {items.map((p) => {
              const arc = (100 * p.amount) / total;
              const start = offset;
              offset += arc;
              const gap = arc >= 100 ? 0 : Math.min(0.55, arc / 5);
              return (
                <circle
                  key={p.label}
                  cx="60"
                  cy="60"
                  r="51"
                  pathLength="100"
                  fill="none"
                  stroke={p.color}
                  strokeWidth={current === p ? 15 : 12}
                  strokeDasharray={String(arc - gap) + " 100"}
                  strokeDashoffset={-start}
                  opacity={current && current !== p ? 0.42 : 1}
                  onMouseEnter={() => setHover(p.label)}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-[15%] flex flex-col items-center justify-center gap-1 text-center">
            <span className="text-xs text-muted">
              {current?.label ?? (debt ? "Custos" : simulated ? "Simulação" : "Venda")}
            </span>
            <b
              className={
                "max-w-full break-words font-semibold tracking-tight " +
                (center.length > 10 ? "text-sm" : "text-xl")
              }
            >
              {center}
            </b>
          </div>
        </div>
        <div onMouseLeave={() => setHover("")}>
          {items.map((p) => (
            <button
              key={p.label}
              type="button"
              className={
                "focus-ring flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2 text-sm hover:bg-panel-inset focus-visible:bg-panel-inset " +
                (p === current ? "bg-panel-inset" : "")
              }
              aria-label={
                p.label +
                ", " +
                money(p.amount) +
                ", " +
                percent((p.amount / total) * 100) +
                (debt ? " dos custos" : " da venda")
              }
              onMouseEnter={() => setHover(p.label)}
              onFocus={() => setFocus(p.label)}
              onBlur={() => setFocus("")}
              onClick={(e) => e.currentTarget.focus()}
            >
              <span className="flex items-center gap-2 text-left">
                <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                {p.label}
              </span>
              <span className="whitespace-nowrap font-medium">{money(p.amount)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Comparison({
  product,
  setPrice,
  checked,
  pricing,
  summary,
  message
}: {
  pricing: PricingInputs;
  summary: string;
  message: string;
  product: Product;
  setPrice: (price: string) => void;
  checked: ReturnType<typeof useCheckedPrices>;
}) {
  const { scenario, listing } = product;
  const result = compareAt(scenario, scenario.price, pricing);
  const missing =
    pricing.icms !== undefined && !pricing.icms
      ? "Informe o ICMS de saída do produto."
      : !scenario.tax.trim()
        ? "Abra Empresa e confirme os dados fiscais para calcular a margem."
        : pricing.icms && !pricing.credit
          ? "Informe o crédito de ICMS aproveitável, inclusive se for zero."
          : !priceInReais(scenario.price) || !scenario.cost.trim()
            ? "Informe o preço de venda e o custo do produto."
            : pricing.local
              ? pricing.local.amazon?.error || "Confira os custos e a meta de margem."
              : listing.manual
                ? "Confira a comissão, o custo de envio e os demais valores informados."
                : message || "Confira os valores informados e a margem desejada.";
  if (!result)
    return (
      <Panel className="flex min-h-[330px] flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-line bg-panel-inset text-green-text">
          <ChartPie size={34} strokeWidth={1.4} />
        </div>
        <h2 className="text-xl font-semibold tracking-tight">Quanto sobra por venda?</h2>
        <p role="status" className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
          {missing}
        </p>
      </Panel>
    );
  const loss = result.contribution < 0;
  const costCents = Math.round(result.parts[0].amount * 100);
  const reduction = result.maxCost == null ? 0 : costCents - Math.round(result.maxCost * 100);
  const reviewCredit =
    result.maxCost != null && hundredths(pricing.credit || "0") > Math.round(result.maxCost * 100);
  const matches = pricing.local ? 0 : marketSample(scenario.name, product.offers).count;
  const delta = result.margin - hundredths(scenario.goal) / 100;
  const gap = Math.abs(delta).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const extra = result.parts.slice(4);
  const [advertising, ...otherCosts] = extra;
  const zeros = otherCosts.filter((p) => !p.amount);
  const simulated = !!product.catalog?.simulated;
  return (
    <Panel className="min-w-0 space-y-4 p-4 tabular-nums sm:px-6 sm:pt-6">
      <div aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <h2 className="font-medium">{loss ? "Déficit por venda" : "Sobra por venda"}</h2>
          {(simulated || loss) && (
            <span className="text-muted">
              {simulated ? "Simulação" : "Venda"} de {money(result.price)}
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <strong
            className={
              "break-all text-4xl font-semibold tracking-tight sm:text-5xl " + (loss ? "text-danger" : "")
            }
          >
            {money(result.contribution)}
          </strong>
          <span
            className={
              "text-lg font-semibold " + (loss ? "text-danger" : delta < 0 ? "text-warn" : "text-green-text")
            }
          >
            {percent(result.margin)} de margem
          </span>
        </div>
        <p className="mt-2 text-sm text-muted">
          {delta >= 0 && gap === "0"
            ? "Meta de " + scenario.goal + "% atingida"
            : (gap === "0" ? "Menos de 0,01" : gap) +
              " p.p. " +
              (delta < 0 ? "abaixo" : "acima") +
              " da meta de " +
              scenario.goal +
              "%"}
        </p>
        {advertising.amount > 0 && (
          <p className="mt-1 text-sm text-muted">
            Antes da publicidade, a margem era de {percent(result.margin + hundredths(scenario.ads) / 100)}.{" "}
            Os adicionais incluem {money(advertising.amount)} de publicidade por unidade.
          </p>
        )}
      </div>
      <div className="border-y border-line py-3">
        <Composition result={result} simulated={simulated} />
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {pricing.local && "Tarifas estimadas. "}
          {loss
            ? "O gráfico mostra os custos, que superam o valor da venda."
            : "A sobra ainda precisa cobrir as despesas fixas."}
          {!pricing.local &&
            !listing.manual &&
            listing.packageMode === "auto" &&
            " Frete com embalagem estimada."}
        </p>
      </div>
      <section>
        <h3 className="mb-3 text-sm font-semibold">Simular outro preço</h3>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ["Cobrir custos variáveis", checked.floor],
              ["Margem de " + scenario.goal + "%", checked.target]
            ] as const
          ).map(([title, value]) => (
            <button
              key={title}
              disabled={value === null}
              className="focus-ring flex flex-col justify-between gap-1 rounded-control border border-line bg-panel-inset p-3 text-left enabled:hover:border-accent"
              onClick={() => value !== null && setPrice(value.toFixed(2).replace(".", ","))}
              aria-label={
                value === null ? undefined : "Simular " + money(value) + " para " + title.toLowerCase()
              }
            >
              <span className="text-xs text-muted">{title}</span>
              {value === null ? (
                <span className="text-sm">{checked.pending ? "Cotando…" : "Sem preço validado"}</span>
              ) : (
                <span className="flex w-full flex-wrap items-center justify-between gap-1 text-lg font-semibold tracking-tight sm:text-xl">
                  {money(value)} <ArrowRight size={17} className="text-green-text" />
                </span>
              )}
            </button>
          ))}
        </div>
        {checked.failed && (
          <button className="mt-2 text-sm underline" onClick={checked.retry}>
            Tentar validar preços novamente
          </button>
        )}
        <p className="mt-3 flow-root text-sm text-muted">
          {reviewCredit ? (
            "Reveja o crédito de ICMS com o fornecedor antes de projetar um custo menor."
          ) : result.maxCost === null ? (
            "Mesmo com custo zero, a venda fica abaixo da meta."
          ) : (
            <>
              Custo máximo para atingir a meta{" "}
              <b className="float-right ml-2 whitespace-nowrap text-ink">{money(result.maxCost)}</b>
            </>
          )}
        </p>
        {reduction > 0 && !reviewCredit && (
          <p className="mt-2 rounded-control bg-panel-inset p-3 text-sm">
            Para atingir a meta de {scenario.goal}% neste preço, negocie uma redução de{" "}
            <strong>{money(reduction / 100)} por unidade</strong> ({percent((100 * reduction) / costCents)}).
            {pricing.credit && " Confira também o crédito de ICMS após a negociação."}
          </p>
        )}
      </section>
      <details className="group border-t border-line text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 pt-3 font-medium">
          Detalhes do cálculo <ChevronDown size={16} className="group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-3 text-xs leading-relaxed text-muted">
          <p>{summary}</p>
          <p>
            {!pricing.local && shippingLabel(pricing.quotes?.[result.price], listing.free) + " · "}
            Impostos estimados {percent(result.taxRate)}
          </p>
          <dl>
            {result.parts
              .filter((p) => !pricing.local || p.label !== "Custo de envio")
              .map((p) => (
                <div key={p.label} className="flex justify-between gap-3 border-b border-line py-1.5">
                  <dt>{p.label}</dt>
                  <dd className="whitespace-nowrap text-ink">{money(p.amount)}</dd>
                </div>
              ))}
          </dl>
          {zeros.length > 0 && <p className="text-warn">Confira os custos zerados antes de apresentar.</p>}
          <p>
            {pricing.local
              ? "Cada preço sugerido considera a faixa de tarifas correspondente."
              : listing.manual
                ? "Projeções com tarifas manuais."
                : checked.pending
                  ? "Conferindo frete e comissão…"
                  : "Cada preço sugerido usa a respectiva cotação."}
          </p>
        </div>
      </details>
      <details className="group border-t border-line text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 pt-3 font-medium">
          Origem dos dados <ChevronDown size={16} className="group-open:rotate-180" />
        </summary>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-2 text-xs text-muted">
          <dt>Tarifas</dt>
          <dd className="text-right">
            {pricing.local
              ? "Tabela estimada"
              : listing.manual
                ? "Informadas manualmente"
                : "Cotação do Mercado Livre"}
          </dd>
          <dt>Imposto</dt>
          <dd className="text-right">
            {percent(result.taxRate)} · {summary.split(" · ")[0]}
          </dd>
          {((!pricing.local && !listing.manual) || pricing.local?.amazon) && (
            <>
              <dt>Embalagem</dt>
              <dd className="text-right">{listing.packageMode === "auto" ? "Estimada" : "Informada"}</dd>
            </>
          )}
          <dt>Concorrência</dt>
          <dd className="text-right">
            {pricing.local
              ? product.offers.length + " referências manuais"
              : matches < 2
                ? "Menos de 2 anúncios semelhantes"
                : matches + " anúncios de título semelhante"}
          </dd>
        </dl>
      </details>
    </Panel>
  );
}
