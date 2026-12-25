"use client";

import { memo, useEffect, useState } from "react";
import { marketSample } from "@/lib/meeting-research";
import { meetingPackage } from "@/lib/meeting-package";
import { post, useMeetingQuotes } from "./MeetingMarketplace";
import { confirmedPrice, otherType, type Product, type Analysis } from "@/lib/meeting-project";
import type { MeetingQuote } from "@/lib/sales-meeting";

export type Quotes = ReturnType<typeof useMeetingQuotes>;
export const waiting = (p: Product): Quotes => ({
  category: undefined,
  parcel: meetingPackage(p.listing, p.scenario.name, p.listing.treeCategory?.categoryName),
  items: undefined,
  options: {},
  rows: {},
  message: "Buscando categoria…",
  failed: false,
  retry: () => {}
});
export type Pair = { key: string; main: Quotes; alternate: Quotes };
export const quoteKey = (p: Product) =>
  JSON.stringify([p.scenario.name, p.scenario.price, p.listing, p.offers.map((o) => [o.price, o.inSample])]);

// Manter as cotações de cada aba vivas para comparar o mix sem armazenar tarifas no arquivo.
export const ProductQuotes = memo(function ProductQuotes({
  product: p,
  report
}: {
  product: Product;
  report: (id: number, pair: Pair) => void;
}) {
  const mlOffers = p.offers.filter((o) => !o.market || o.market === "mercado_livre");
  if (p.catalog && mlOffers.length > 1) {
    const { mean } = marketSample(p.scenario.name, mlOffers);
    if (mean != null) mlOffers.unshift({ title: "Média", price: mean.toFixed(2) });
  }
  const main = useMeetingQuotes(p.scenario, mlOffers, p.listing);
  // O comparativo de modalidades usa só a venda própria. A concorrência usa o anúncio selecionado.
  const alternate = useMeetingQuotes(p.scenario, [], {
    ...p.listing,
    manual: p.listing.manual || !main.category,
    treeCategory: main.category ?? null,
    listingTypeId: otherType(p.listing.listingTypeId)
  });
  const key = quoteKey(p);
  const signature = JSON.stringify([main, alternate]);
  useEffect(() => {
    report(p.id, { key, main, alternate });
    // O conteúdo das cotações identifica o estado, inclusive o fim de uma tentativa.
  }, [p.id, key, signature, report]);
  return null;
});

type Checked = { key: string; floor: number | null; target: number | null };
export function useCheckedPrices(a: Analysis) {
  const [state, setState] = useState<Checked>();
  const [attempt, setAttempt] = useState(0);
  const { result, listing, category, scenario, pricing, row } = a;
  const key =
    result && !listing.manual && category && row
      ? JSON.stringify({
          scenario,
          pricing: { ...pricing, quotes: undefined },
          row,
          listing,
          categoryId: category.categoryId,
          floor: result.floor,
          target: result.target,
          price: result.price,
          attempt
        })
      : "";
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const input = JSON.parse(key);
      const { listing: l, categoryId } = input;
      const cache = new Map<number, Promise<MeetingQuote | null>>();
      cache.set(input.price, Promise.resolve(input.row));
      function get(price: number) {
        if (controller.signal.aborted) return Promise.resolve(null);
        const saved = cache.get(price);
        if (saved) return saved;
        const promise = post(
          "/api/pre-venda/cotacao",
          {
            price,
            categoryId,
            free: l.free,
            listingTypeId: l.listingTypeId,
            weightG: +l.weightG,
            heightCm: +l.heightCm,
            widthCm: +l.widthCm,
            lengthCm: +l.lengthCm
          },
          controller.signal
        )
          .then((data) => data.quote ?? null)
          .catch(() => null);
        cache.set(price, promise);
        return promise;
      }
      const [floor, target] = await Promise.all(
        (["floor", "target"] as const).map((kind) =>
          confirmedPrice(input.scenario, input.pricing, input[kind], kind, get)
        )
      );
      if (!controller.signal.aborted) setState({ key, floor, target });
    }, 550);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);
  const checked = pricing.local || listing.manual ? result : state?.key === key ? state : null;
  return {
    floor: checked?.floor ?? null,
    target: checked?.target ?? null,
    pending: !!key && !checked,
    retry: () => setAttempt((n) => n + 1),
    failed:
      !!checked &&
      !!result &&
      ((result.target != null && checked.target == null) || (result.floor != null && checked.floor == null))
  };
}
