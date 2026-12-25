import type { Analysis, Product } from "./meeting-project";
import { rankOffers } from "./meeting-offers";
import { compareAt, priceInReais, readOffers, type Offer } from "./sales-meeting";
import { hundredths } from "./sales-viability";

function identity(card: Offer) {
  if (!card.url) return "";
  const url = new URL(card.url);
  const item = url.pathname.match(/\bMLB-?(\d+)\b/i);
  return item ? "MLB" + item[1] : url.origin + url.pathname.replace(/\/$/, "");
}

// Uma nova leitura substitui só as capturas do lote, respeitando a seleção anterior.
export function mergeCapture(product: Product, cards: unknown, at: string): Product {
  const keep = product.offers.filter((o) => (o.market && o.market !== "mercado_livre") || !o.fromCatalog);
  const seen = new Set(keep.map(identity));
  const previous = new Map(product.offers.filter((o) => o.fromCatalog).map((o) => [identity(o), o.inSample]));
  const fresh: Offer[] = [];
  for (const { card, similar } of rankOffers(product.scenario.name, readOffers(cards))) {
    if (fresh.length >= 6 || keep.length + fresh.length >= 100) break;
    const key = identity(card);
    if (!similar || seen.has(key)) continue;
    seen.add(key);
    fresh.push({
      ...card,
      market: "mercado_livre",
      fromCatalog: true,
      ...(previous.get(key) == null ? {} : { inSample: previous.get(key) })
    });
  }
  return { ...product, offers: [...keep, ...fresh], researchedAt: at };
}

// O teste manual de um kit continua disponível em Concorrência, sem contaminar o lote.
export function marketSample(name: string, offers: Offer[]) {
  const prices = new Map<string, number>();
  for (const { card, similar } of rankOffers(
    name,
    offers.filter((o) => !o.market || o.market === "mercado_livre")
  )) {
    const price = priceInReais(card.price);
    if (!similar || !card.url || !price || card.inSample === false) continue;
    prices.set(identity(card), Math.round(price * 100));
  }
  const count = prices.size;
  const total = [...prices.values()].reduce((a, b) => a + b, 0);
  return { count, mean: count >= 2 ? Math.round(total / count) / 100 : null };
}

export const groups = {
  met: { label: "Na meta", color: "text-green-text" },
  adjust: { label: "Abaixo da meta", color: "text-warn" },
  loss: { label: "Com prejuízo", color: "text-danger" },
  missing: { label: "Dados insuficientes", color: "text-muted" }
};

export function marketOutcome(a: Analysis) {
  const { count, mean } = marketSample(a.name, a.offers);
  // A média tem cotação própria, inclusive quando o arquivo não contém preço de venda.
  const result =
    mean != null && a.market === "mercado_livre" ? compareAt(a.scenario, mean.toFixed(2), a.pricing) : null;
  const group: keyof typeof groups = !result
    ? "missing"
    : result.status === "Prejuízo"
      ? "loss"
      : result.status === "Atinge a meta" ||
          (result.status === "Equilíbrio" && hundredths(a.scenario.goal) === 0)
        ? "met"
        : "adjust";
  return { count, mean, result, group };
}
