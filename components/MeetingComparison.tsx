"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Panel } from "./hud";
import { MarketplaceLogo } from "./PricingMarketplaceTabs";
import { markets, type Market } from "@/lib/meeting-market";
import { money } from "@/lib/utils";
import { hundredths } from "@/lib/sales-viability";
import { catalogTerms, type CatalogComparison, type MarketRows } from "@/lib/meeting-comparison";
import { priceInReais } from "@/lib/sales-meeting";
import { percent } from "./MeetingSimulation";

export function MeetingComparison({
  rows,
  inputs,
  open,
  mlMessage,
  simulated
}: {
  rows: MarketRows;
  inputs: ReactNode;
  open: (market: Market) => void;
  mlMessage: string;
  simulated: boolean;
}) {
  const valid = rows.filter((r) => r.result);
  const achieved = valid.filter((r) => r.meets).length;
  const goal = hundredths(rows[0].analysis.scenario.goal) / 100;
  const min = Math.min(0, ...valid.map((r) => r.result!.margin)) * 1.1;
  const scale =
    Math.max(1, Number.isFinite(goal) ? goal : 0, ...valid.map((r) => r.result!.margin)) * 1.1 - min;
  const amazon = rows.find((r) => r.market === "amazon")!;
  const base = valid[0]?.result;
  const grid =
    "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 md:grid-cols-[minmax(0,1.65fr)_1fr_1fr_minmax(0,1.4fr)_1rem]";
  return (
    <Panel className="space-y-5 p-4 tabular-nums sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Quanto sobra em cada canal?</h2>
          <p className="mt-1 text-sm text-muted" aria-live="polite">
            {valid.length
              ? (achieved === 1 ? "1 canal atinge a meta" : achieved + " canais atingem a meta") +
                (valid.length < rows.length ? " · " + (rows.length - valid.length) + " sem cálculo" : "")
              : "Complete os dados da simulação."}
          </p>
        </div>
        <div className="grid w-full grid-cols-3 gap-2 sm:w-96">{inputs}</div>
      </div>
      {simulated && (
        <p className="text-xs text-info">Preço projetado pela calculadora, aplicado aos quatro canais.</p>
      )}
      <div>
        <div className={grid + " mb-1 text-right text-xs font-medium text-muted"}>
          <span className="text-left">Marketplace</span>
          <span className="hidden md:block">Tarifas e logística</span>
          <span>Sobra / un.</span>
          <span>Margem</span>
        </div>
        {rows.map(({ market, detail, result: r, reason, total, meets }) => {
          const color = !r
            ? "text-muted"
            : r.contribution < 0
              ? "text-danger"
              : meets
                ? "text-green-text"
                : "text-warn";
          return (
            <button
              key={market}
              type="button"
              aria-label={"Abrir simulação de " + markets[market]}
              onClick={() => open(market)}
              className={
                grid +
                " focus-ring w-full gap-y-1 border-t border-line py-4 text-right text-sm hover:bg-panel-inset"
              }
            >
              <span className="min-w-0 text-left">
                <span className="flex items-center gap-2 font-semibold">
                  <MarketplaceLogo marketplace={market} />
                  {markets[market]}
                </span>
                <span className="mt-1 hidden text-xs leading-relaxed text-muted md:block">{detail}</span>
              </span>
              {r ? (
                <>
                  <span className="hidden text-muted md:block">{money(total)}</span>
                  <strong
                    className={"whitespace-nowrap md:text-lg " + (r.contribution < 0 ? "text-danger" : "")}
                  >
                    {money(r.contribution)}
                  </strong>
                  <span className={color + " flex items-center justify-end gap-3 font-semibold"}>
                    <span className="relative hidden h-2 flex-1 rounded-full bg-panel-inset md:block">
                      <span
                        className="absolute inset-y-0 rounded-full bg-current"
                        style={{
                          left: ((Math.min(0, r.margin) - min) / scale) * 100 + "%",
                          width: (Math.abs(r.margin) / scale) * 100 + "%"
                        }}
                      />
                      <span
                        className="absolute -inset-y-1 w-px bg-ink opacity-60"
                        style={{ left: ((goal - min) / scale) * 100 + "%" }}
                      />
                    </span>
                    <span className="min-w-16">{percent(r.margin)}</span>
                  </span>
                </>
              ) : (
                <span className="col-span-2 text-xs text-warn md:col-span-3">
                  {market === "mercado_livre" && reason === "Cotação pendente" && mlMessage
                    ? mlMessage
                    : reason}{" "}
                  · Abrir
                </span>
              )}
              <ChevronRight size={16} className="hidden text-muted md:block" />
              <span className="col-span-full text-left text-xs text-muted md:hidden">
                {detail}
                {r && " · Tarifas e logística " + money(total)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="space-y-1.5 border-t border-line pt-4 text-xs leading-relaxed text-muted">
        <p>
          Selecione um canal para ajustar as condições.{" "}
          <span className="hidden md:inline">O traço marca a meta de margem. </span>A sobra ainda precisa
          cobrir despesas fixas.
        </p>
        {base && (
          <p>
            Impostos {percent(base.taxRate)}
            {base.parts[4].amount > 0 && " · Publicidade simulada " + money(base.parts[4].amount)}
            {" · Outros custos por peça " + money(base.parts.slice(5).reduce((s, x) => s + x.amount, 0))}
          </p>
        )}
        {amazon.result && (
          <p>
            Amazon ·{" "}
            {amazon.analysis.pricing.local?.amazon?.benefits === "none"
              ? "Estimativa sem Amazon Vantagens."
              : "Estimativa com Amazon Vantagens."}{" "}
            {amazon.result.price >= 79 && amazon.analysis.packageNote}
            {amazon.result.price >= 200 &&
              amazon.analysis.pricing.local?.amazon?.origin === "unknown" &&
              " · Maior tarifa regional por falta de origem."}
          </p>
        )}
        {amazon.result?.price === 30 && (
          <p className="text-warn">
            Amazon · No limite de R$ 30, usamos a tarifa DBA de R$ 6,50. Confirme na conta.
          </p>
        )}
        {rows[0].result && rows[0].analysis.packageNote && (
          <p>Mercado Livre · {rows[0].analysis.packageNote}</p>
        )}
      </div>
    </Panel>
  );
}

export function ChannelCatalog({
  items,
  select
}: {
  items: CatalogComparison;
  select: (id: number) => void;
}) {
  return (
    <Panel className="min-w-0 space-y-3 p-4 sm:p-6">
      <h2 className="font-semibold">Margem por produto e canal</h2>
      <p className="text-xs text-muted">
        Cada linha usa o mesmo preço nos quatro canais. Selecione um produto para conferir os custos e ajustar
        a venda.
      </p>
      <p className="text-xs text-muted">{catalogTerms(items).join("  •  ")}</p>
      <div className="max-h-[60vh] overflow-auto rounded-control border border-line">
        <table className="w-full min-w-[700px] text-right text-sm tabular-nums">
          <thead className="sticky top-0 bg-panel-inset text-xs text-muted">
            <tr>
              <th className="p-3 text-left">Produto</th>
              <th className="p-3">Venda</th>
              {items[0].rows.map(({ market }) => (
                <th className="p-3" key={market}>
                  <span className="inline-flex items-center gap-1">
                    <MarketplaceLogo marketplace={market} />
                    {markets[market]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map(({ id, simulated, rows }) => {
              const a = rows[0].analysis;
              return (
                <tr key={id} className="border-t border-line hover:bg-panel-inset">
                  <td className="max-w-[245px] p-3 text-left">
                    <button
                      className="focus-ring break-words text-left font-semibold underline underline-offset-4"
                      onClick={() => select(id)}
                    >
                      {a.name}
                    </button>
                    <span className="block text-xs text-muted">Meta {a.scenario.goal}%</span>
                  </td>
                  <td className="whitespace-nowrap p-3">
                    {priceInReais(a.scenario.price) ? money(priceInReais(a.scenario.price)) : "Sem preço"}
                    {simulated && <span className="block text-xs text-info">Simulado</span>}
                  </td>
                  {rows.map(({ market, result: r, meets, reason }) => (
                    <td key={market} className="p-3">
                      {r ? (
                        <>
                          <strong
                            className={
                              r.contribution < 0 ? "text-danger" : meets ? "text-green-text" : "text-warn"
                            }
                          >
                            {percent(r.margin)}
                          </strong>
                          <span className="block whitespace-nowrap text-xs text-muted">
                            {money(r.contribution)}
                          </span>
                        </>
                      ) : (
                        <span className="text-xs text-muted">{reason}</span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Valores por unidade antes dos custos fixos. Verde atinge a meta, amarelo fica abaixo e vermelho indica
        perda. Preços simulados são projeções.
      </p>
    </Panel>
  );
}
