// Brasil, consulta em 24/12/2026. Fontes e premissas em docs/pre-venda-amazon-magalu.md.
// https://venda.amazon.com.br/precos e https://venda.amazon.com.br/cresca/dba
import { z } from "zod";

export const amazonSettingsSchema = z.object({
  plan: z.enum(["professional", "individual"]).default("professional"),
  origin: z.enum(["unknown", "sp", "capital", "other"]).default("unknown"),
  benefits: z.enum(["none", "pix", "installments", "both"]).default("none")
});
export type AmazonSettings = z.infer<typeof amazonSettingsSchema>;
export const defaultAmazon = amazonSettingsSchema.parse({});

function rule(label: string, rate: number, pattern?: RegExp, min = 200, split = 0) {
  return { label, rate, pattern, min, split };
}

// A sugestão pelo título é independente da árvore do Mercado Livre.
export const amazonCategories = {
  apparel: rule(
    "Roupas e acessórios",
    14,
    /\b(baby ?looks?|camisetas?|camisas?|blusas?|shorts?|bermudas?|calcas?|vestidos?|saias?|croppeds?|regatas?|pijamas?|moletons?|moletom|jaquetas?|meias?|cuecas?|lingerie|leggings?|casacos?)\b/
  ),
  travel: rule("Bagagem e acessórios de viagem", 14, /\b(malas?|necessaires?|frascos? .*viagem)\b/),
  shoes: rule(
    "Calçados, bolsas e óculos escuros",
    14,
    /\b(tenis|sapatos?|chinelos?|sandalias?|bolsas?|botas?|oculos de sol)\b/
  ),
  stationery: rule(
    "Papelaria e escritório",
    13,
    /\b(cadernos?|canetas?|lapis|agendas?|marcadores?|pinceis atomicos?)\b/
  ),
  electronicAccessories: rule(
    "Acessórios eletrônicos e de PC",
    15,
    /\b(capinhas?|cabos? usb|carregadores?|mouses?|adaptadores? usb|peliculas? para celular)\b/,
    200,
    10000
  ),
  furniture: rule("Móveis", 15, /\b(cadeiras?|sofas?|estantes?|escrivaninhas?|guarda roupas?)\b/, 200, 20000),
  home: rule("Casa", 12, /\b(travesseiros?|lencois|lencol|almofadas?|toalhas?|cortinas?|tapetes?)\b/),
  kitchen: rule(
    "Cozinha",
    12,
    /\b(panelas?|frigideiras?|canecas?|copos?|tacas?|air fryers?|liquidificadores?|batedeiras?)\b/
  ),
  appliances: rule(
    "Linha branca e ar-condicionado",
    11,
    /\b(geladeiras?|refrigeradores?|ar condicionado|fogoes|fogao)\b/,
    100
  ),
  auto: rule("Peças e acessórios automotivos", 12),
  baby: rule("Produtos para bebês", 12, /\b(fraldas?|mamadeiras?|chupetas?)\b/),
  beauty: rule("Beleza", 13, /\b(shampoos?|xampus?|batons?|batom|esmaltes?|maquiagem|perfumes?)\b/),
  luxury: rule("Beleza de luxo", 14),
  books: rule("Livros", 15, /\blivros?\b/),
  camera: rule("Câmera e fotografia", 11),
  computer: rule("PC", 12, /\b(notebooks?|macbooks?|computadores?)\b/),
  electronics: rule("Eletrônicos portáteis", 13),
  food: rule("Comidas e bebidas", 10, /\b(cafes?|arroz|chocolates?|farinhas?)\b/, 100),
  games: rule("Videogames e consoles", 11, /\b(xbox|playstation|videogames?)\b/),
  garden: rule("Jardim e piscina", 12),
  health: rule("Saúde e cuidados pessoais", 12, undefined, 100),
  industry: rule("Indústria e ciência", 12, undefined, 100),
  instruments: rule("Instrumentos musicais e acessórios", 12),
  jewelry: rule("Joias", 14, /\b(aneis|anel|brincos?|pulseiras?|colares?)\b/),
  liquor: rule("Bebidas alcoólicas", 11, /\b(vinhos?|cervejas?|vodka|whisky)\b/, 100),
  music: rule("Música", 15),
  personal: rule("Eletroportáteis de cuidado pessoal", 12),
  pet: rule("Animais de estimação", 12, /\b(racao|racoes|petiscos? para caes)\b/),
  phone: rule("Celulares", 11, /\b(iphone|smartphones?|celulares|celular)\b/),
  sports: rule("Esportes, aventura e lazer", 12),
  tires: rule("Pneus e rodas", 10, /\bpneus?\b/, 100),
  tools: rule("Ferramentas e construção", 11, /\b(furadeiras?|parafusadeiras?)\b/),
  toys: rule("Brinquedos e jogos", 12, /\b(bonecas?|brinquedos?|quebra cabeca)\b/),
  tv: rule("TV, áudio e cinema em casa", 10),
  video: rule("Vídeo e DVD", 15),
  watch: rule("Relógios", 13, /\brelogios?\b/),
  other: rule("Demais categorias", 15)
};
export type AmazonCategory = keyof typeof amazonCategories;
export const amazonKeys = Object.keys(amazonCategories) as [AmazonCategory, ...AmazonCategory[]];

export function suggestAmazon(name: string) {
  const text = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
  return amazonKeys.find((k) => amazonCategories[k].pattern?.test(text));
}

type Parcel = { weightG: string; heightCm: string; widthCm: string; lengthCm: string };
export function amazonContext(
  settings: AmazonSettings,
  category: AmazonCategory | undefined,
  parcel: Parcel
) {
  const sides = [parcel.heightCm, parcel.widthCm, parcel.lengthCm].map(Number);
  const weight = Number(parcel.weightG);
  const grams = Math.ceil(Math.max(weight, (sides[0] * sides[1] * sides[2]) / 6)) + 20;
  const error = !category
    ? "Escolha a categoria da Amazon"
    : ![weight, ...sides].every((v) => Number.isFinite(v) && v > 0)
      ? "Confira peso e medidas"
      : Math.max(...sides) > 100 || sides.reduce((a, b) => a + b, 0) > 200 || grams >= 22000
        ? "Confira elegibilidade DBA, medidas e peso abaixo de 22 kg"
        : "";
  return { ...settings, category, grams, error };
}
export type AmazonContext = ReturnType<typeof amazonContext>;

// Centavos por faixa de peso. Última posição = adicional por kg acima de 10 kg.
export const maxAmazonCents = 2_000_000;
const weights = [250, 500, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
const bands = [
  [1195, 1285, 1345, 1400, 1495, 1615, 1700, 2500, 2600, 2700, 2800, 3950, 305],
  [1395, 1500, 1570, 1635, 1745, 1885, 1990, 3000, 3100, 3200, 3300, 4600, 305],
  [1595, 1715, 1795, 1875, 1995, 2155, 2275, 3400, 3500, 3600, 3700, 5275, 305],
  [1795, 1930, 2020, 2110, 2240, 2420, 2560, 3800, 3900, 4000, 4100, 5900, 350]
];
const regional = {
  sp: [1995, 2045, 2145, 2295, 2395, 2595, 2795, 3695, 3945, 4045, 4545, 5995, 400],
  capital: [1995, 2045, 2145, 2295, 2395, 2595, 2795, 3445, 3695, 4045, 4695, 6145, 400],
  other: [2045, 2095, 2195, 2345, 2445, 2595, 2795, 3695, 3945, 4045, 4695, 6595, 400]
};
export const amazonStarts = [1, 3000, 5000, 7900, 10000, 12000, 15000, 20000];
function dba(cents: number, { grams, origin }: AmazonContext) {
  if (cents < 7900) return cents < 3000 ? 450 : cents < 5000 ? 650 : 675;
  const row =
    cents >= 20000
      ? regional[origin === "unknown" ? "other" : origin]
      : bands[cents < 10000 ? 0 : cents < 12000 ? 1 : cents < 15000 ? 2 : 3];
  const index = weights.findIndex((w) => grams <= w);
  return index >= 0 ? row[index] : row[11] + Math.ceil((grams - 10000) / 1000) * row[12];
}
export function amazonFees(cents: number, input?: AmazonContext) {
  if (!input?.category || input.error || !Number.isSafeInteger(cents) || cents < 1 || cents > maxAmazonCents)
    return null;
  const { rate, min, split } = amazonCategories[input.category];
  const excess = split ? Math.max(0, cents - split) : 0;
  const percentFeeCents = Math.max(min, Math.round(((cents - excess) * rate + excess * 10) / 100));
  const fixedFeeCents = input.plan === "individual" ? 200 : 0;
  const benefitCents = Math.round(
    (cents * (input.benefits === "none" ? 0 : input.benefits === "both" ? 25 : 15)) / 1000
  );
  return {
    percentBps: rate * 100,
    percentFeeCents,
    fixedFeeCents,
    benefitCents,
    totalFeeCents: percentFeeCents + fixedFeeCents + benefitCents,
    shippingCents: dba(cents, input)
  };
}

export function amazonAccountLabel({ plan, benefits }: AmazonSettings) {
  return (
    (plan === "professional" ? "Profissional" : "Individual") +
    " · " +
    {
      none: "Sem programa extra",
      pix: "Pix",
      installments: "Parcelamento",
      both: "Pix e parcelamento"
    }[benefits]
  );
}
