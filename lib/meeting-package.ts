// Hipóteses de pré-venda para um pacote de varejo. Não são medidas do cadastro
// nem tarifas do ML. A cotação sempre usa a API com o pacote escolhido.
type Profile = [pattern: RegExp, label: string, grams: number, height: number, width: number, length: number];
const profiles: Profile[] = [
  [
    /\b(?:frascos?|potes?|recipientes?)\b.*\bviagem\b|\bviagem\b.*\bfrascos?\b/,
    "frascos de viagem",
    150,
    5,
    16,
    18
  ],
  [
    /\b(?:capinhas?|capas?|peliculas?)\b.*\b(?:celulares?|iphone|galaxy|smartphones?)\b/,
    "acessórios de celular",
    100,
    3,
    11,
    20
  ],
  [/\b(?:brincos?|aneis|anel|colares?|pulseiras?|bijuterias?)\b/, "bijuterias", 80, 4, 9, 12],
  [/\b(?:meias?|cuecas?|calcinhas?|lingerie)\b/, "roupa íntima", 120, 4, 15, 20],
  [/\b(?:pijamas?|camisolas?)\b/, "pijamas", 350, 5, 23, 30],
  [/\b(?:baby ?looks?|camisetas?|camisas?|regatas?|croppeds?|blusas?)\b/, "camisetas e blusas", 250, 4, 22, 28],
  [/\b(?:casacos?|jaquetas?|moletom|moletons|blazers?)\b/, "agasalhos", 850, 10, 30, 35],
  [/\b(?:vestidos?|saias?|bermudas?|shorts?|leggings?)\b/, "roupas leves", 400, 5, 24, 30],
  [/\b(?:calcas?|jeans)\b/, "calças", 700, 7, 26, 32],
  [/\b(?:chinelos?|sandalias?)\b/, "sandálias", 500, 11, 19, 31],
  [/\b(?:tenis|sapatos?|calcados?|sapatilhas?)\b/, "tênis e sapatos", 950, 13, 22, 34],
  [/\b(?:botas?|coturnos?)\b/, "botas", 1450, 15, 28, 38],
  [/\b(?:necessaires?|estojos?)\b/, "estojos", 200, 7, 13, 22],
  [/\bmalas? (?:de |para )?(?:viagem|bordo|rodinhas)\b|^malas?$/, "malas de viagem", 3700, 28, 44, 66],
  [
    /\bcadeiras? (?:de |para )?(?:escritorio|gamer|computador)\b/,
    "cadeiras de escritório",
    14500,
    34,
    62,
    76
  ],
  [/\bmicro ?ondas\b/, "micro-ondas", 15500, 38, 48, 58],
  [/\b(?:air ?fryers?|fritadeiras?)\b/, "fritadeiras", 5200, 38, 35, 38],
  [/\b(?:liquidificadores?|liquidificador|batedeiras?)\b/, "eletroportáteis", 2500, 33, 22, 29],
  [/\b(?:mochilas?|bolsas?)\b/, "bolsas e mochilas", 700, 12, 32, 42],
  [/\b(?:batons?|batom|esmaltes?|rimel|delineadores?)\b/, "maquiagem compacta", 100, 5, 10, 15],
  [/\b(?:perfumes?|colonias?)\b/, "perfumes", 400, 9, 12, 18],
  [
    /\b(?:shampoos?|xampus?|condicionadores?|hidratantes?|cremes?|sabonetes?)\b/,
    "higiene e beleza",
    450,
    8,
    10,
    23
  ],
  [/\b(?:garrafas?|squeezes?)\b/, "garrafas", 450, 11, 11, 29],
  [/\b(?:canecas?|copos?|tacas?)\b/, "copos e canecas", 450, 14, 14, 16],
  [/\b(?:panelas?|frigideiras?)\b/, "panelas", 1800, 16, 28, 42],
  [/\b(?:travesseiros?|almofadas?)\b/, "travesseiros e almofadas", 900, 18, 40, 55],
  [/\b(?:toalhas?|lencois|lencol)\b/, "cama e banho", 650, 9, 25, 34],
  [/\b(?:canetas?|lapis|marcadores?|pinceis)\b/, "escrita e desenho", 100, 4, 10, 22],
  [/\b(?:cadernos?|livros?|agendas?)\b/, "livros e cadernos", 550, 5, 23, 31],
  [
    /\b(?:cabos?|carregadores?|adaptadores?|fones? de ouvido|mouses?)\b/,
    "acessórios eletrônicos",
    200,
    6,
    12,
    18
  ],
  [/\b(?:smartphones?|celular|celulares|iphone)\b/, "celulares", 450, 8, 13, 22],
  [/\b(?:notebooks?|macbooks?)\b/, "notebooks", 2800, 12, 34, 47],
  [
    /\b(?:cafes?|farinhas?|graos?|arroz|whey|creatina|racao|racoes|chocolates?)\b/,
    "alimentos e suplementos",
    550,
    9,
    15,
    23
  ],
  [/\b(?:vinhos?|espumantes?|whisky|whiskey|vodka)\b/, "bebidas em vidro", 1550, 13, 13, 36]
];

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9,.]+/g, " ")
    .trim();
const dimensions = (g: number, h: number, w: number, l: number) => ({
  weightG: String(g),
  heightCm: String(h),
  widthCm: String(w),
  lengthCm: String(l)
});
const genericPackage = dimensions(500, 10, 15, 20);
export const defaultPackage = { ...genericPackage, packageMode: "auto" as "auto" | "manual" };
type PackageInput = typeof defaultPackage;

export function meetingPackage(input: PackageInput, name: string, category = "") {
  const { weightG, heightCm, widthCm, lengthCm } = input;
  if (input.packageMode === "manual") {
    return { values: { weightG, heightCm, widthCm, lengthCm }, label: "Embalagem ajustada", generic: false };
  }
  const title = normalize(name);
  const leaf = normalize(category);
  const profile =
    profiles.find(([pattern]) => pattern.test(title)) ?? profiles.find(([pattern]) => pattern.test(leaf));
  if (!profile) {
    return { values: genericPackage, label: "Embalagem estimada · referência genérica", generic: true };
  }
  const [, label, grams, h, w, l] = profile;
  // Somente produtos vendidos por peso. Capacidade de carga e volume de recipientes
  // não representam o peso enviado. Não inferir quantidade a partir de um SKU.
  const mass =
    /^(alimentos e suplementos|higiene e beleza)$/.test(label) &&
    title.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g)\b/);
  const net = mass ? Number(mass[1].replace(",", ".")) * (mass[2] === "kg" ? 1000 : 1) : 0;
  const unit = net >= 1 && net <= 50000 ? Math.ceil(net * 1.05 + 25) : grams;
  const count = title.match(
    /\b(?:kit|combo|pack|conjunto)\s+(?:com |de )?(\d{1,2})\s+(?:unidades?|un|pares|camisetas|camisas|livros|canecas|copos|garrafas|pacotes|cadernos|pijamas|toalhas)\b/
  );
  const units = count && label !== "frascos de viagem" ? Math.max(1, Number(count[1])) : 1;
  // Escala aproximada de volume para conjuntos ou pesos diferentes da referência.
  const scale = Math.cbrt(units * Math.max(1, unit / grams));
  return {
    values: dimensions(unit * units, Math.ceil(h * scale), Math.ceil(w * scale), Math.ceil(l * scale)),
    label: "Embalagem estimada · " + label + (units > 1 ? " × " + units : ""),
    generic: false
  };
}
