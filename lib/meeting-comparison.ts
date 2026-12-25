import { maxAmazonCents, amazonAccountLabel, amazonCategories } from "./amazon-dba";
import { markets, type Market } from "./meeting-market";
import {
  analyze,
  type Analysis,
  type Meeting,
  type Product,
  type QuoteSet,
  typeName
} from "./meeting-project";
import { hundredths } from "./sales-viability";
import { priceInReais } from "./sales-meeting";

export function channelDetail(a: Analysis) {
  const amazon = a.pricing.local?.amazon;
  if (amazon)
    return [
      "DBA",
      amazon.category ? amazonCategories[amazon.category].label : "",
      amazon.benefits === "none"
        ? amazon.plan === "professional"
          ? "Profissional"
          : "Individual"
        : amazonAccountLabel(amazon)
    ]
      .filter(Boolean)
      .join(" · ");
  if (a.market === "mercado_livre")
    return a.listing.manual ? "Tarifas manuais" : typeName(a.listing.listingTypeId) + " · " + a.shipping;
  return a.market === "shopee" ? "Tabela CNPJ" : "Serviço de envio incluído";
}

export function compareMarkets(data: Meeting, p: Product, main?: QuoteSet) {
  return (Object.keys(markets) as Market[]).map((market) => {
    const a = analyze(p, data.fiscal, main, undefined, market, data.amazon);
    const r = a.result;
    const reason = !a.scenario.tax
      ? "Confira os impostos"
      : !priceInReais(p.scenario.price) || !p.scenario.cost.trim()
        ? "Informe venda e custo"
        : market === "amazon" && (priceInReais(p.scenario.price) ?? 0) * 100 > maxAmazonCents
          ? "Preço acima do limite DBA"
          : a.pricing.local?.amazon?.error ||
            (market === "mercado_livre" && !p.listing.manual && !a.row
              ? "Cotação pendente"
              : "Confira os dados");
    return {
      market,
      detail: channelDetail(a),
      result: r,
      reason: r ? "" : reason,
      total: r ? r.channel + r.shipping : null,
      meets: !!r && r.margin >= hundredths(p.scenario.goal) / 100,
      analysis: a
    };
  });
}
export type MarketRows = ReturnType<typeof compareMarkets>;

export type CatalogComparison = { id: number; simulated: boolean; rows: MarketRows }[];
export function catalogTerms(items: CatalogComparison) {
  const ml = new Set(items.filter((i) => i.rows[0].result).map((i) => i.rows[0].detail));
  const account = items[0].rows.find((c) => c.market === "amazon")!.analysis.pricing.local!.amazon!;
  const approximate =
    account.origin === "unknown" &&
    items.some((i) => i.rows.some((c) => c.market === "amazon" && (c.result?.price ?? 0) >= 200));
  return [
    "Mercado Livre · " +
      (ml.size === 1 ? [...ml][0] : ml.size ? "Condições por produto" : "Cotação pendente"),
    "Amazon DBA · " +
      amazonAccountLabel(account) +
      (approximate ? " · Maior tarifa regional por falta de origem" : "")
  ];
}
