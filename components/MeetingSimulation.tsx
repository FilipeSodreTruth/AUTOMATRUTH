"use client";
import { MeetingBenchmark, type BenchmarkProps } from "./MeetingBenchmark";
import { OfferPhoto } from "./MeetingOffers";
import { Panel } from "@/components/hud";
import { Button, Select } from "@/components/ui";
import { money } from "@/lib/utils";
import { compareAt, priceInReais, type Offer } from "@/lib/sales-meeting";
import { typeName, type Analysis } from "@/lib/meeting-project";
import { ArrowLeft, ArrowRight, X } from "lucide-react";

import { useState } from "react";
import { MeetingImpact, percent } from "./MeetingImpact";
import { hundredths } from "@/lib/sales-viability";
import { rankOffers } from "@/lib/meeting-offers";

export { percent };

type Props = {
  analysis: Analysis;
  select: (price: string, type: string, free: boolean) => void;
  retry?: () => void;
  quoteMessage?: string;
};

function Difference({ value }: { value: number }) {
  const rounded = Math.round(value * 100);
  return (
    <span
      className={"text-xs " + (rounded > 0 ? "text-green-text" : rounded < 0 ? "text-danger" : "text-muted")}
    >
      {!rounded ? "Mesma sobra" : money(Math.abs(rounded) / 100) + (rounded > 0 ? " a mais" : " a menos")}
    </span>
  );
}

export function ListingComparison({ analysis: a, select, retry }: Props) {
  if (a.pricing.local || a.listing.manual) return null;
  const base = a.result;
  const rows = a.variants(a.scenario.price);
  const alternate = rows.find(
    (v) => v.type !== a.listing.listingTypeId && v.free === a.row?.free && !v.blocked && v.result
  );
  const delta = base && alternate?.result ? alternate.result.contribution - base.contribution : 0;
  return (
    <Panel className="space-y-4 p-4 sm:p-5">
      <h2 className="font-semibold">Quanto sobra em cada anúncio?</h2>
      {base ? (
        <>
          <p className="text-sm text-muted">
            Venda a <b className="text-ink">{money(base.price)}</b>.{" "}
            {alternate && Math.abs(delta) >= 0.005 ? (
              <>
                Com o mesmo frete, trocar para{" "}
                <strong className="text-ink">{typeName(alternate.type)}</strong> deixa{" "}
                <strong className="text-ink">
                  {money(Math.abs(delta))} {delta > 0 ? "a mais" : "a menos"}
                </strong>{" "}
                por unidade.
              </>
            ) : (
              "Compare a sobra com a do anúncio atual."
            )}
          </p>
          <div style={{ containerType: "inline-size" }}>
            <div className="meeting-options text-sm tabular-nums">
              <div aria-hidden className="meeting-option-header px-4 pb-2 text-right text-xs text-muted">
                <span className="text-left">Anúncio e frete</span>
                <span>Tarifas</span>
                <span>Seu envio</span>
                <span>Sobra por venda</span>
                <span>Diferença</span>
                <span />
              </div>
              {rows.map((v) => {
                const selected = v.type === a.listing.listingTypeId && v.free === a.row?.free;
                const r = v.result;
                const delivery = v.free
                  ? "Frete grátis pelo vendedor"
                  : v.blocked || !v.option
                    ? "Padrão"
                    : v.option.byMeli
                      ? "Padrão · comprador ou ML"
                      : "Frete pago pelo comprador";
                return (
                  <div
                    key={v.type + String(v.free)}
                    className={
                      "meeting-option rounded-control border p-4 " +
                      (selected ? "border-accent bg-[rgb(var(--accent-rgb)/.05)]" : "border-line")
                    }
                  >
                    <div className="min-w-0 text-left">
                      <strong className="font-semibold">{typeName(v.type)}</strong>
                      <p className="mt-1 text-xs text-muted">{delivery}</p>
                    </div>
                    {r && !v.blocked ? (
                      <>
                        <div className="meeting-option-cost">
                          <span className="sr-only">Tarifas </span>
                          {money(r.parts[1].amount)}
                        </div>
                        <div className="meeting-option-cost">
                          <span className="sr-only">Seu envio </span>
                          {money(r.shipping)}
                        </div>
                        <div className="text-right">
                          <span className="sr-only">Sobra por venda </span>
                          <b className={r.contribution < 0 ? "text-danger" : ""}>{money(r.contribution)}</b>
                          <div className="text-xs text-muted">{percent(r.margin)} de margem</div>
                        </div>
                        {selected ? (
                          <>
                            <span className="text-muted">—</span>
                            <span className="text-xs font-semibold text-green-text">Anúncio atual</span>
                          </>
                        ) : (
                          <>
                            <Difference value={r.contribution - base.contribution} />
                            <Button
                              variant="ghost"
                              className="justify-self-end px-2 text-ink"
                              aria-label={
                                "Usar " +
                                typeName(v.type) +
                                (v.free ? " com frete grátis" : " com frete padrão")
                              }
                              onClick={() => select(a.scenario.price, v.type, v.free)}
                            >
                              Usar <ArrowRight size={14} />
                            </Button>
                          </>
                        )}
                      </>
                    ) : (
                      <span className="col-[2/-1] text-xs text-muted">
                        {v.blocked
                          ? "Frete grátis obrigatório"
                          : retry
                            ? "Sem cotação"
                            : "Aguardando cotação"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted">Conclua a simulação para comparar os anúncios.</p>
      )}
      {retry && (
        <Button onClick={retry} variant="secondary">
          Tentar cotar novamente
        </Button>
      )}
    </Panel>
  );
}

export function CompetitorPrices({
  analysis: a,
  select,
  remove,
  checked,
  setSample,
  retry,
  quoteMessage
}: Props & BenchmarkProps & { remove?: (offer: Offer) => void }) {
  const base = a.result;
  const [choice, setChoice] = useState<{ last: Offer; selected: Offer }>();
  const [expanded, setExpanded] = useState(false);
  const latest = a.offers[a.offers.length - 1];
  const selected =
    choice && latest === choice.last && a.offers.includes(choice.selected) ? choice.selected : null;
  if (a.offers.length > 1 && !selected) {
    return (
      <Panel className="min-w-0 space-y-3 p-4 text-sm tabular-nums sm:p-5">
        <MeetingBenchmark
          analysis={a}
          checked={checked}
          setSample={setSample}
          expanded={expanded}
          setExpanded={setExpanded}
          detail={(offer) => setChoice({ last: latest, selected: offer })}
        />
        {quoteMessage && !base && (
          <p role="status" className="text-xs text-muted">
            {quoteMessage}
          </p>
        )}
        {retry && (
          <Button onClick={retry} variant="ghost">
            Tentar cotar novamente
          </Button>
        )}
      </Panel>
    );
  }
  const o = selected ?? latest;
  const r = o && compareAt(a.scenario, o.price, a.pricing);
  const hint = o?.url && rankOffers(a.name, [o])[0];
  const caution =
    hint && !hint.similar
      ? hint.label === "Kit"
        ? "O preço do kit pode incluir várias unidades"
        : hint.label
      : undefined;
  return (
    <Panel className="min-w-0 space-y-4 p-4 text-sm tabular-nums sm:p-5">
      {a.offers.length > 1 && (
        <button
          type="button"
          onClick={() => setChoice(undefined)}
          className="focus-ring flex min-h-8 items-center gap-2 rounded-md text-sm text-green-text"
        >
          <ArrowLeft size={16} /> Voltar à visão geral
        </button>
      )}
      <h2 className="text-base font-semibold">E se você igualar o preço?</h2>
      {a.offers.length > 1 && (
        <Select
          aria-label="Concorrente em comparação"
          value={a.offers.indexOf(o)}
          onChange={(e) => setChoice({ last: latest, selected: a.offers[Number(e.target.value)] })}
        >
          {a.offers.map((item, i) => {
            const result = item === o ? r : compareAt(a.scenario, item.price, a.pricing);
            return (
              <option key={i} value={i}>
                {money(priceInReais(item.price))} · {result ? percent(result.margin) + " de margem · " : ""}
                {item.title}
              </option>
            );
          })}
        </Select>
      )}
      {o && (
        <div className="flex items-center gap-3 border-b border-line pb-4">
          {o.thumbnail && <OfferPhoto offer={o} />}
          <div className="min-w-0 flex-1">
            {o.url ? (
              <a
                href={o.url}
                target="_blank"
                rel="noreferrer"
                className="break-words font-medium underline underline-offset-2"
              >
                {o.title}
              </a>
            ) : (
              <span className="break-words font-medium">{o.title}</span>
            )}
            <p className="mt-1 text-xs text-muted">
              Preço do concorrente · <b className="text-ink">{money(priceInReais(o.price))}</b>
            </p>
          </div>
          {remove && (
            <Button
              variant="ghost"
              className="h-11 w-11 shrink-0 px-2"
              aria-label={"Remover " + o.title}
              onClick={() => remove(o)}
            >
              <X size={17} />
            </Button>
          )}
        </div>
      )}
      {a.offers.length === 1 && setSample && (caution || o.inSample != null) && (
        <label className="flex min-h-9 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={o.inSample ?? !caution}
            onChange={(e) => setSample(new Map([[o, e.target.checked]]))}
          />
          Incluir na análise e no PDF
        </label>
      )}
      {base && !o && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-panel-inset p-4">
          <div>
            Seu preço <strong>{money(base.price)}</strong>
          </div>
          <div>
            Sobra <strong>{money(base.contribution)}</strong> · {percent(base.margin)}
          </div>
        </div>
      )}
      {(!base || (o && !r)) && (
        <p role="status" className="text-sm text-muted">
          {quoteMessage || "Confira o preço, os custos e os impostos na simulação."}
        </p>
      )}
      {!o && (
        <p className="text-sm text-muted">
          Inclua um anúncio ou informe o preço de um concorrente para ver se a margem atinge sua meta.
        </p>
      )}
      {r && (
        <>
          {base ? (
            <MeetingImpact base={base} match={r} goal={hundredths(a.scenario.goal) / 100} caution={caution} />
          ) : (
            <p>
              Ao igualar, sua sobra seria de <b>{money(r.contribution)}</b> · {percent(r.margin)}
            </p>
          )}
          {a.pricing.quotes?.[r.price]?.required && !a.listing.free && (
            <p className="text-xs text-warn">Frete grátis obrigatório neste preço</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="min-w-0 flex-[1_1_180px] text-xs leading-relaxed text-muted">
              Sua margem de contribuição estimada, antes das despesas fixas.
              {!a.pricing.local && !a.listing.manual && (
                <span className="block">
                  {typeName(a.listing.listingTypeId)} · {a.shipping}
                </span>
              )}
            </p>
            {r.price !== base?.price && (
              <Button
                variant="secondary"
                onClick={() => select(o.price, a.listing.listingTypeId, a.listing.free)}
              >
                Simular este preço
              </Button>
            )}
          </div>
        </>
      )}
      {retry && (
        <Button onClick={retry} variant="ghost">
          Tentar cotar novamente
        </Button>
      )}
    </Panel>
  );
}
