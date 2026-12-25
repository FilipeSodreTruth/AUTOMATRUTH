import {
  amazonCategories,
  amazonContext,
  amazonKeys,
  amazonSettingsSchema,
  defaultAmazon,
  suggestAmazon,
  type AmazonCategory
} from "./amazon-dba";
import { markets, policy, type Market } from "./meeting-market";
import { meetingPackage, defaultPackage } from "./meeting-package";
import { z } from "zod";
import type { MlCategorySuggestion } from "./ml-pricing-category";
import { emptyFiscal, fiscalRate, fiscalShare, revenue, type Fiscal } from "./meeting-tax";
import {
  compareAt,
  emptyScenario,
  offerThumbnail,
  normalizeMoney,
  priceInReais,
  type Offer,
  type Scenario,
  type PricingInputs,
  type MeetingQuote,
  type ShippingOptions
} from "./sales-meeting";
import { hundredths } from "./sales-viability";

export const defaultListing = {
  listingTypeId: "gold_special",
  categoryId: "",
  categoryQuery: "",
  treeCategory: null as MlCategorySuggestion | null,
  manual: false,
  free: true,
  ...defaultPackage,
  icms: "",
  credit: ""
};
export type Listing = typeof defaultListing;
export type Product = {
  researchedAt?: string;
  amazonCategory?: AmazonCategory;
  catalog?: { sku: string; simulated: boolean };
  listing: Listing;
  id: number;
  scenario: Scenario;
  offers: Offer[];
  units: string;
};
// A reunião continua compatível com arquivos que guardam percentuais diferentes por produto.
export function commonAdvertising(products: Product[]) {
  const points = hundredths(products[0].scenario.ads);
  if (!(points >= 0 && points <= 10000) || products.some((p) => hundredths(p.scenario.ads) !== points))
    return null;
  return String(points / 100).replace(".", ",");
}

export const newProduct = (id: number, ads = emptyScenario.ads): Product => ({
  id,
  listing: { ...defaultListing },
  scenario: { ...emptyScenario, ads },
  offers: [],
  units: ""
});
export function newMeeting() {
  return {
    version: 1,
    market: "mercado_livre" as Market,
    amazon: defaultAmazon,
    client: "",
    cnpj: "",
    fiscal: { ...emptyFiscal },
    products: [newProduct(1)],
    operation: { monthly: "0", fixed: "0", setup: "0" }
  };
}
export type Meeting = ReturnType<typeof newMeeting>;
export function changeName(p: Product, name: string) {
  if (p.scenario.name.trim() === name.trim()) return { ...p, scenario: { ...p.scenario, name } };
  return {
    ...p,
    scenario: { ...p.scenario, name },
    offers: [],
    researchedAt: undefined,
    amazonCategory: undefined,
    catalog: p.catalog ? { sku: "", simulated: p.catalog.simulated } : undefined,
    listing: { ...p.listing, ...defaultPackage, categoryId: "", categoryQuery: "", treeCategory: null }
  };
}

// Arquivos locais contêm só as entradas. Reconsultar o ML é obrigatório na retomada.
const str = z.string().max(500);
const category = z.object({
  categoryId: z.string().regex(/^MLB\d{1,12}$/),
  categoryName: str,
  categoryPath: z.array(z.object({ id: str, name: str })),
  domainId: str.nullable(),
  domainName: str.nullable()
});
const marketSchema = z.enum(["mercado_livre", "shopee", "tiktok", "amazon"]);
const validOffer = z.object({
  fromCatalog: z.boolean().optional(),
  inSample: z.boolean().optional(),
  thumbnail: z.preprocess(offerThumbnail,z.string().optional()),
  market: marketSchema.optional(),
  title: str,
  price: str,
  url: z
    .string()
    .url()
    .refine((value) => {
      try {
        const u = new URL(value);
        return (
          u.protocol === "https:" &&
          !u.username &&
          !u.password &&
          /(^|\.)mercadolivre\.com\.br$/i.test(u.hostname)
        );
      } catch {
        return false;
      }
    })
    .optional()
});
const scenario = z.object(
  Object.fromEntries(Object.keys(emptyScenario).map((key) => [key, str])) as Record<
    keyof Scenario,
    typeof str
  >
);
const file = z.object({
  version: z.literal(1),
  market: marketSchema.default("mercado_livre"),
  amazon: amazonSettingsSchema.default(defaultAmazon),
  client: str,
  cnpj: str,
  fiscal: z.object({
    mode: z.enum(["", "simples", "mei", "presumido", "real", "manual"]),
    amount: str,
    manual: str,
    confirmed: z.boolean(),
    monthly: z.boolean()
  }),
  operation: z.object({ monthly: str, fixed: str, setup: str }),
  products: z
    .array(
      z.object({
        id: z.number().int().positive(),
        scenario,
        amazonCategory: z.enum(amazonKeys).optional(),
        shippingCosts: z.object({ shopee: str.optional(), tiktok: str.optional() }).optional(),
        catalog: z.object({ sku: str, simulated: z.boolean() }).optional(),
        researchedAt: z.string().datetime().optional(),
        offers: z.array(validOffer).max(100),
        units: str,
        listing: z.object({
          listingTypeId: z.enum(["gold_special", "gold_pro"]),
          categoryId: str,
          categoryQuery: str,
          treeCategory: category.nullable(),
          manual: z.boolean(),
          free: z.boolean(),
          packageMode: z.enum(["auto", "manual"]).optional(),
          weightG: str,
          heightCm: str,
          widthCm: str,
          lengthCm: str,
          icms: str,
          credit: str
        })
      })
    )
    .min(1)
    .max(100)
});
export function readMeeting(raw: string, onLegacyShipping?: () => void): Meeting {
  const data = file.parse(JSON.parse(raw));
  if (data.products.some((p) => Object.values(p.shippingCosts ?? {}).some((v) => v && priceInReais(v)))) {
    onLegacyShipping?.();
  }
  const products = data.products.map(({ shippingCosts: _legacy, ...p }, i): Product => {
    // Arquivos anteriores não distinguiam a embalagem padrão de uma edição manual.
    const l = p.listing;
    const unchanged =
      l.weightG === defaultPackage.weightG &&
      l.heightCm === defaultPackage.heightCm &&
      l.widthCm === defaultPackage.widthCm &&
      l.lengthCm === defaultPackage.lengthCm;
    return {
      ...p,
      id: i + 1,
      listing: { ...l, packageMode: l.packageMode ?? (unchanged ? "auto" : "manual") }
    };
  });
  return { ...data, products };
}

export type QuoteSet = {
  category?: MlCategorySuggestion;
  rows: Record<string, MeetingQuote>;
  options: Record<string, ShippingOptions>;
};
export const typeName = (id: string) => (id === "gold_pro" ? "Premium" : "Clássico");
export const otherType = (id: string) => (id === "gold_pro" ? "gold_special" : "gold_pro");
export function shippingLabel(row: MeetingQuote | undefined, free: boolean) {
  if (row?.required) return "Frete grátis obrigatório";
  if (row?.byMeli) return "Frete padrão com benefício do ML";
  return (row?.free ?? free) ? "Frete grátis pelo vendedor" : "Frete pago pelo comprador";
}
export function analyze(
  p: Product,
  fiscal: Fiscal,
  quotes?: QuoteSet,
  alternate?: QuoteSet,
  market: Market = "mercado_livre",
  settings = defaultAmazon
) {
  if (market !== "mercado_livre") {
    quotes = undefined;
    alternate = undefined;
  }
  const category = quotes?.category;
  const parcel = meetingPackage(p.listing, p.scenario.name, category?.categoryName);
  const l = { ...p.listing, ...parcel.values };
  const amazon =
    market === "amazon"
      ? amazonContext(settings, p.amazonCategory ?? suggestAmazon(p.scenario.name), l)
      : undefined;
  const local = market !== "mercado_livre" ? { market, amazon } : undefined;
  const scenario = { ...p.scenario, tax: fiscalRate(fiscal, l.icms) };
  const pricing: PricingInputs = {
    share: fiscalShare(fiscal),
    local,
    quotes: local || l.manual ? undefined : (quotes?.rows ?? {}),
    ...(fiscal.mode === "presumido"
      ? { icms: l.icms, credit: l.credit, quarter: revenue(fiscal.amount) }
      : {})
  };
  const method =
    (
      {
        simples: fiscal.monthly ? "Simples · média mensal × 12 (estimativa)" : "Simples · Anexo I",
        mei: "MEI · rateio do DAS",
        presumido: "Lucro Presumido · revenda interna",
        real: "Lucro Real · média histórica",
        manual: "Alíquota informada"
      } as Record<string, string>
    )[fiscal.mode] || "";
  const packageNote =
    (local && !amazon) || (!local && l.manual)
      ? ""
      : parcel.label +
        " · " +
        l.weightG +
        " g · " +
        l.heightCm +
        " × " +
        l.widthCm +
        " × " +
        l.lengthCm +
        " cm";
  const summary = amazon
    ? [
        method,
        "Amazon DBA",
        amazon.plan === "individual" ? "Individual" : "Profissional",
        amazon.category ? amazonCategories[amazon.category].label : "Categoria pendente"
      ].join(" · ")
    : local
      ? method + " · " + markets[market] + " · Tabela " + policy[local.market]
      : method +
        " · Mercado Livre" +
        " · " +
        (l.manual
          ? "Tarifas manuais"
          : typeName(l.listingTypeId) +
            " · " +
            (category ? category.categoryName + " (" + category.categoryId + ")" : "Categoria pendente") +
            " · reputação verde");
  const price = priceInReais(scenario.price);
  const result = compareAt(scenario, scenario.price, pricing);
  const row = price ? pricing.quotes?.[price] : undefined;
  const variants = (raw: string) => {
    if (local || l.manual) return [];
    const key = priceInReais(raw);
    return ["gold_special", "gold_pro"].flatMap((type) => {
      const pairs = type === l.listingTypeId ? quotes : alternate;
      const pair = key ? pairs?.options[key] : null;
      return [false, true].map((free) => {
        const option = free ? pair?.free : pair?.standard;
        return {
          type,
          free,
          option,
          blocked: !free && !!pair?.free?.required,
          result: key && option ? compareAt(scenario, raw, { ...pricing, quotes: { [key]: option } }) : null
        };
      });
    });
  };
  return {
    scenario,
    pricing,
    method,
    summary,
    packageNote,
    result,
    variants,
    category,
    row,
    units: p.units,
    listing: l,
    market,
    offers: p.offers.filter((o) => (o.market ?? "mercado_livre") === market),
    name: scenario.name.trim() || "Produto " + p.id,
    shipping: amazon
      ? "Logística DBA incluída nas tarifas"
      : local
        ? market === "tiktok"
          ? "Serviço de envio incluído nas tarifas"
          : "Tarifas para CNPJ"
        : shippingLabel(row, l.free)
  };
}
export type Analysis = ReturnType<typeof analyze>;

// Cada preço publicado na tela precisa passar pela cotação da própria faixa.
// A tarifa total pode arredondar diferente da projeção percentual.
export async function confirmedPrice(
  s: Scenario,
  pricing: PricingInputs,
  initial: number | null,
  kind: "floor" | "target",
  get: (price: number) => Promise<MeetingQuote | null>
) {
  const goal = kind === "floor" ? 0 : hundredths(s.goal) / 100;
  let next = initial,
    best: number | null = null;
  const seen = new Set<number>();
  for (let i = 0; next != null && i < 8; i++) {
    const price: number = next;
    if (seen.has(price) || price > 999999999) break;
    seen.add(price);
    const row = await get(price);
    if (!row) break;
    const result = compareAt(s, price.toFixed(2), { ...pricing, quotes: { [price]: row } });
    if (!result) break;
    if (result.margin >= goal) {
      best = price;
      next = result[kind];
      if (next === null || next >= price) break;
    } else {
      next = result[kind];
      if (next !== null && next <= price) next = (Math.round(price * 100) + 1) / 100;
    }
  }
  return best;
}

export function operationTotals(rows: Pick<Analysis, "result" | "units">[], op: Meeting["operation"]) {
  const [monthly, fixed, setup] = [op.monthly, op.fixed, op.setup].map(
    (v) => hundredths(normalizeMoney(v)) / 100
  );
  if (![monthly, fixed, setup].every(Number.isFinite)) return null;
  let volume = 0,
    sales = 0,
    contribution = 0;
  for (const { result, units } of rows) {
    if (!units.trim()) continue;
    if (!/^\d{1,7}$/.test(units)) return null;
    const amount = Number(units);
    if (!amount) continue;
    if (!result) return null;
    volume += amount;
    sales += amount * result.price;
    contribution += amount * result.contribution;
  }
  if (!volume) return null;
  const costs = monthly + fixed;
  const balance = contribution - costs;
  return {
    volume,
    sales,
    contribution,
    costs,
    setup,
    balance,
    first: balance - setup,
    breakEven: contribution > 0 ? Math.ceil((costs * volume) / contribution - 1e-10) : null
  };
}
