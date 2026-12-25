import type { Analysis } from "./meeting-project";
import { rankOffers } from "./meeting-offers";
import { compareAt, priceInReais } from "./sales-meeting";
import { hundredths } from "./sales-viability";

export function references(a: Analysis) {
  return rankOffers(a.name, a.offers)
    .flatMap(({ card, similar, label }) => {
      const price = priceInReais(card.price);
      if (price == null) return [];
      const warning = card.url && !similar ? label : "";
      return [
        {
          card,
          price,
          warning,
          included: card.inSample ?? !warning
        }
      ];
    })
    .sort((left, right) => left.price - right.price);
}

export function benchmark(a: Analysis) {
  const rows = references(a).map((row) => ({
    ...row,
    result: compareAt(a.scenario, row.card.price, a.pricing)
  }));
  const selected = rows.filter((row) => row.included);
  const count = selected.length;
  if (!count) return { rows, selected, stats: null };
  // A unidade é o anúncio. A margem sempre usa a tarifa daquele preço.
  const cents = selected.map((row) => Math.round(row.price * 100));
  const total = cents.reduce((sum, n) => sum + n, 0);
  const middle = Math.floor(count / 2);
  const own = priceInReais(a.scenario.price);
  const goal = hundredths(a.scenario.goal);
  const stats = {
    count,
    min: cents[0] / 100,
    max: cents[count - 1] / 100,
    mean: Math.round(total / count) / 100,
    median: Math.round((cents[middle] + cents[Math.floor((count - 1) / 2)]) / 2) / 100,
    gap: own == null ? null : ((Math.round(own * 100) * count - total) * 100) / total,
    warnings: selected.filter((row) => row.warning).length,
    pending: selected.filter((row) => !row.result).length,
    meets: selected.filter(
      ({ result: r }) => r && (r.status === "Atinge a meta" || (goal === 0 && r.status === "Equilíbrio"))
    ).length
  };
  return { rows, selected, stats };
}
