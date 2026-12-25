import { amazonStarts, maxAmazonCents, type AmazonContext } from "./amazon-dba";
import { localFees, maxLocalCents, type Market, type LocalMarket } from "./meeting-market";
import { blankSale, calculateSaleAmounts, hundredths, type TaxShare } from "./sales-viability";

export const emptyScenario = {
  name: "",
  price: "",
  cost: "",
  tax: "",
  commission: "",
  freight: "",
  ads: "0",
  packing: "0",
  returns: "0",
  extraRate: "0",
  fee: "0",
  other: "0",
  goal: "10"
};
export type Scenario = typeof emptyScenario;
export type Offer = { fromCatalog?: boolean; inSample?: boolean; market?: Market; title: string; price: string; url?: string; thumbnail?: string };

export function normalizeMoney(raw: string) {
  return raw
    .trim()
    .replace(/^\s*R\$\s*/, "")
    .replace(/^(\d{1,3}(?:\.\d{3})+)(?=,\d{1,2}$)/, (n) => n.replaceAll(".", ""));
}
export function priceInReais(raw: string) {
  const cents = hundredths(normalizeMoney(raw));
  return cents > 0 ? cents / 100 : null;
}

export type MeetingQuote = {
  commission: number;
  fee: number;
  freight: number;
  total: number;
  free: boolean;
  weight: number;
  byMeli?: boolean;
  required?: boolean;
};
export type ShippingOptions = { standard: MeetingQuote | null; free: MeetingQuote | null };
export type PricingInputs = {
  local?: { market: LocalMarket; amazon?: AmazonContext };
  quotes?: Record<string, MeetingQuote>;
  icms?: string;
  credit?: string;
  quarter?: number;
  share?: TaxShare;
};
export function compareAt(base: Scenario, rawPrice = base.price, context: PricingInputs = {}) {
  const current = evaluateAt(base, rawPrice, context);
  if (!current || !context.local) return current;
  return {
    ...current,
    floor: localMinimum(base, context, "floor"),
    target: localMinimum(base, context, "target")
  };
}

// Dentro de cada faixa, o custo da plataforma nunca diminui. O preço necessário
// com a tarifa congelada é o limite inferior para a próxima tentativa. Recalcular
// em centavos também cobre os saltos de arredondamento das taxas de envio.
export function localMinimum(base: Scenario, context: PricingInputs, kind: "floor" | "target") {
  if (!context.local) return null;
  const starts =
    context.local.market === "amazon"
      ? amazonStarts
      : context.local.market === "shopee"
        ? [1, 800, 8000, 10000, 20000]
        : [1, 5000, 83342];
  const limit = context.local.market === "amazon" ? maxAmazonCents : maxLocalCents;
  for (const [i, start] of starts.entries()) {
    const end = (starts[i + 1] ?? limit + 1) - 1;
    let cents = start;
    for (let pass = 0; pass < 96 && cents <= end; pass++) {
      const current = evaluateAt(base, (cents / 100).toFixed(2), context);
      const next = current?.[kind];
      if (next == null) return null;
      const needed = Math.round(next * 100);
      if (needed <= cents) return cents / 100;
      cents = needed;
    }
    if (cents <= end) return null;
  }
  return null;
}

function evaluateAt(base: Scenario, rawPrice: string, context: PricingInputs) {
  const price = priceInReais(rawPrice);
  if (price === null || !base.tax.trim() || (context.quarter && price > context.quarter)) return null;
  const cents = Math.round(price * 100);
  if (context.local && cents > maxLocalCents) return null;
  const fees = context.local ? localFees(context.local.market, cents, context.local.amazon) : null;
  if (context.local && !fees) return null;
  // O serviço de envio do TikTok compõe as tarifas. Só o ML tem frete separado.
  const channelFee = fees ? (fees.totalFeeCents + fees.shippingCents) / 100 : 0;
  const quote = fees
    ? {
        commission: 0,
        fee: channelFee,
        total: channelFee,
        freight: 0
      }
    : context.quotes?.[price];
  if (context.quotes && !quote) return null;
  const s = quote
    ? {
        ...base,
        commission: String(quote.commission),
        fee: String(quote.fee),
        freight: String(quote.freight)
      }
    : base;
  const state = context.icms ?? "0";
  const federal = ((hundredths(s.tax) - hundredths(state)) / 100).toFixed(2);
  const fixed = [s.packing, s.returns, s.other].map((n) => hundredths(normalizeMoney(n)));
  const ads = hundredths(s.ads),
    extraRate = hundredths(s.extraRate);
  const input = {
    ...blankSale,
    ...s,
    cost: normalizeMoney(s.cost),
    fee: normalizeMoney(s.fee),
    freight: normalizeMoney(s.freight),
    other: (fixed.reduce((a, b) => a + b, 0) / 100).toFixed(2),
    mode: "manual",
    federal,
    state,
    credit: normalizeMoney(context.credit ?? "0"),
    price: price.toFixed(2)
  };
  // Para o preço observado, usar o valor total da tarifa retornado pelo ML.
  // Os limites são projeções pela composição percentual + fixa da cotação.
  const calculate = (row: typeof input) =>
    calculateSaleAmounts(row, Math.round((context.quarter ?? 0) * 100), context.share).result;
  const projection = calculate(input);
  const result =
    quote && !fees ? calculate({ ...input, commission: "0", fee: String(quote.total) }) : projection;
  if (!result || !projection) return null;
  const cost = hundredths(input.cost) / 100;
  const channel = quote?.total ?? (price * hundredths(s.commission)) / 10000 + hundredths(input.fee) / 100;
  const shipping = hundredths(input.freight) / 100;
  const parts = [
    { label: "Produto", amount: cost, color: "var(--info)" },
    { label: fees ? "Tarifas do canal" : "Comissão e tarifa", amount: channel, color: "#a78bfa" },
    { label: "Custo de envio", amount: shipping, color: "#f59e0b" },
    { label: "Impostos estimados", amount: result.tax, color: "#e879a5" },
    { label: "Publicidade", amount: (price * ads) / 10000, color: "var(--muted)" },
    { label: "Comissão adicional", amount: (price * extraRate) / 10000, color: "#818cf8" },
    { label: "Embalagem", amount: fixed[0] / 100, color: "#14b8a6" },
    { label: "Reserva para devoluções", amount: fixed[1] / 100, color: "#fb7185" },
    { label: "Outros custos", amount: fixed[2] / 100, color: "#94a3b8" }
  ];
  const { contribution, margin } = result;
  const { floor, target } = projection;
  const maxCost = result.maxCost;
  return {
    price,
    shipping,
    channel,
    contribution,
    status: result.status,
    margin,
    floor,
    target,
    parts,
    maxCost,
    taxRate: context.share ? (context.share.taxCents / context.share.revenueCents) * 100 : result.rate
  };
}

export function mlSearch(name: string) {
  const term = name.trim().replace(/\s+/g, "-");
  return term && term !== "." && term !== ".."
    ? "https://lista.mercadolivre.com.br/" + encodeURIComponent(term)
    : "";
}

export function offerThumbnail(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        /(^|\.)mlstatic\.com$/.test(url.hostname)) return url.href;
  } catch { /* Uma foto inválida não descarta o preço. */ }
}

export function readOffers(cards: unknown): Offer[] {
  const unique = new Map<string, Offer>();
  if (!Array.isArray(cards)) return [];
  for (const card of cards.slice(0, 30)) {
    if (typeof card?.title !== "string" || !card.title.trim() || typeof card.permalink !== "string") continue;
    if (typeof card.price !== "number" || !priceInReais(String(card.price))) continue;
    try {
      const url = new URL(card.permalink);
      if (
        url.protocol !== "https:" ||
        !/(^|\.)mercadolivre\.com\.br$/.test(url.hostname) ||
        url.username ||
        url.password
      )
        continue;
      const thumbnail = offerThumbnail(card.thumbnail);
      const offer = { title: card.title.trim(), price: card.price.toFixed(2), url: url.href,
        ...(thumbnail ? {thumbnail} : {}) };
      unique.set(offer.url, offer);
    } catch {
      continue;
    }
  }
  return [...unique.values()];
}

// Empates entre departamentos exigem escolha. A ordem do ML pode favorecer
// um atributo do título ("elétrica") em vez do produto ("cafeteira").
export function suggestCategory<T extends { categoryName: string }>(
  query: string,
  items: T[]
): T | undefined {
  if (items.length < 2) return items[0];
  const words = (text: string) =>
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2)
      .map((w) => w.replace(/s$/, ""));
  const terms = words(query);
  const scores = items.map((i) =>
    words(i.categoryName).reduce((score, w) => score + (terms.includes(w) ? 1 : 0), 0)
  );
  const best = Math.max(...scores);
  return best && scores.indexOf(best) === scores.lastIndexOf(best) ? items[scores.indexOf(best)] : undefined;
}
