import type { ApparelOpportunityProfile } from "./profile";

export type ComparableDecision = boolean | null;
export type ComparisonConfidence = "high" | "low";

export type ComparableReasonCode =
  | "invalid_confirmed_profile"
  | "invalid_candidate_identity"
  | "invalid_price"
  | "kit_or_wholesale"
  | "wrong_condition"
  | "wrong_garment_type"
  | "wrong_audience"
  | "plus_size_mismatch"
  | "ambiguous_garment_type"
  | "conflicting_garment_signals"
  | "ambiguous_audience"
  | "ambiguous_plus_size"
  | "conflicting_size_signals"
  | "ambiguous_fabric"
  | "conflicting_fabric"
  | "ambiguous_differentiator"
  | "conflicting_differentiator"
  | "ambiguous_brand_demand"
  | "matching_garment";

export type ComparableReason = {
  code: ComparableReasonCode;
  message: string;
};

export type ComparableAssessment = {
  included: ComparableDecision;
  comparisonConfidence: ComparisonConfidence;
  primaryReason: ComparableReasonCode;
  reasons: ComparableReason[];
};

export type ComparableCard = {
  mlItemId?: string | null;
  mlProductId?: string | null;
  permalink?: string | null;
  title?: string | null;
  price?: number | null;
};

const REASON_MESSAGES: Record<ComparableReasonCode, string> = {
  invalid_confirmed_profile: "O perfil confirmado possui fatos ausentes ou contraditorios e precisa ser reconfirmado.",
  invalid_candidate_identity: "O anuncio nao possui identidade verificavel do Mercado Livre.",
  invalid_price: "O anuncio nao possui preco positivo valido para comparacao de mercado.",
  kit_or_wholesale: "O anuncio declara kit, lote, atacado ou multiplas unidades.",
  wrong_condition: "O anuncio declara produto usado, seminovo ou recondicionado.",
  wrong_garment_type: "O anuncio declara uma familia de peca diferente da confirmada.",
  wrong_audience: "O anuncio declara publico, genero ou faixa etaria incompativel.",
  plus_size_mismatch: "O anuncio declara grade plus size ou regular incompativel com o perfil.",
  ambiguous_garment_type: "O titulo nao confirma de forma clara a familia da peca.",
  conflicting_garment_signals: "O titulo apresenta mais de uma familia de peca conflitante.",
  ambiguous_audience: "O titulo nao confirma de forma clara o publico da peca.",
  ambiguous_plus_size: "O titulo nao confirma se a grade e plus size ou regular.",
  conflicting_size_signals: "O titulo declara ao mesmo tempo grade plus size e regular.",
  ambiguous_fabric: "O titulo nao confirma o tecido ou linha informada no catalogo.",
  conflicting_fabric: "O titulo declara tecido ou linha diferente do fato confirmado no catalogo.",
  ambiguous_differentiator: "O titulo nao confirma o diferencial central da peca.",
  conflicting_differentiator: "O titulo declara o oposto do diferencial central confirmado.",
  ambiguous_brand_demand: "A revisao selecionou demanda de marca, mas o titulo nao confirma a marca do catalogo.",
  matching_garment: "O anuncio confirma peca, publico e diferenciais comparaveis.",
};

const GARMENT_ALIASES: Record<string, readonly string[]> = {
  legging: ["legging", "leggings"],
  bermuda: ["bermuda", "bermudas", "ciclista"],
  short: ["short", "shorts"],
  calca: ["calca", "calcas"],
  camiseta: ["camiseta", "camisetas", "tshirt", "camisa", "camisas"],
  blusa: ["blusa", "blusas", "blusinha", "blusinhas"],
  regata: ["regata", "regatas"],
  top: ["top", "tops"],
  vestido: ["vestido", "vestidos"],
  saia: ["saia", "saias"],
  // "jardineira"/"salopete" sao a mesma familia do macacao e faltavam: numa
  // busca de vestido apareceu "Jardineira Suspensorio Salopete" e, sem o alias,
  // o titulo nao declarava familia nenhuma - entao nao dava pra excluir.
  macacao: ["macacao", "macacoes", "jardineira", "jardineiras", "salopete", "salopetes", "macaquinho", "macaquinhos"],
  jaqueta: ["jaqueta", "jaquetas"],
  casaco: ["casaco", "casacos"],
  moletom: ["moletom", "moletons"],
};

// Tecidos que o titulo declara. Faltavam os que aparecem no dia a dia do cliente
// e que separam segmentos bem diferentes: "viscolycra" (basico) x "tricoline"
// (festa/infantil caro) x "tule" - vistos na varredura real, com preco de R$62 e
// de R$396 no mesmo resultado de busca.
export const FABRICS = new Set([
  "algodao", "poliester", "poliamida", "elastano", "viscose", "linho", "la", "seda",
  "nylon", "suplex", "lycra", "microfibra", "canelado", "canelada", "dryfit",
  "viscolycra", "viscolaycra", "tricoline", "tule", "malha", "moletinho", "jeans",
  "couro", "veludo", "cetim", "flanelado", "flanelada", "peluciado", "peluciada"
]);
const FEMALE = new Set(["feminina", "feminino", "mulher", "mulheres"]);
const MALE = new Set(["masculina", "masculino", "homem", "homens"]);
const ADULT = new Set(["adulto", "adulta", "adultos", "adultas"]);
const JUVENILE = new Set(["juvenil", "juvenis", "adolescente", "adolescentes"]);
const CHILD = new Set(["infantil", "crianca", "criancas", "menina", "menino", "kids", "kid"]);
const BABY = new Set(["bebe", "baby", "recem", "nascido", "nascida"]);
export const USED = new Set(["usado", "usada", "usados", "usadas", "seminovo", "seminova", "recondicionado", "recondicionada", "refurbished"]);
export const KIT = new Set(["kit", "kits", "atacado", "wholesale", "lote", "fardo", "pack", "combo"]);
const PLUS = new Set(["plus", "plussize", "curvy", "curve"]);
const PLUS_SIZES = new Set(["g1", "g2", "g3", "g4", "g5", "xg", "xgg", "xxg", "xxgg"]);
const REGULAR_SIZES = new Set(["pp", "p", "m", "g", "gg"]);
const SILHOUETTES: Record<string, ReadonlySet<string>> = {
  fitted: new Set(["justa", "justo", "ajustada", "ajustado", "slim", "acinturada", "acinturado"]),
  loose: new Set(["solta", "solto", "ampla", "amplo", "oversized"]),
  straight: new Set(["reta", "reto"]),
  evase: new Set(["evase"])
};

type Tokenized = { text: string; tokens: string[]; set: Set<string> };
type Audience = { age: "adult" | "juvenile" | "child" | "baby" | "unknown"; gender: "female" | "male" | "unknown" };

function normalizedText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .slice(0, 600)
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Exportados para a varredura de mercado (scan-comparability.ts), que compara
// anuncio com anuncio sem ter perfil confirmado. Duplicar o vocabulario faria as
// duas listas divergirem com o tempo.
export function tokenize(value: unknown): Tokenized {
  const text = normalizedText(value);
  const tokens = text.split(" ").filter(Boolean).slice(0, 80).map((token) => token.slice(0, 48));
  return { text: tokens.join(" "), tokens, set: new Set(tokens) };
}

export function hasAny(tokens: Set<string>, values: ReadonlySet<string>): boolean {
  for (const value of values) if (tokens.has(value)) return true;
  return false;
}

function containsPhrase(value: Tokenized, phrase: string): boolean {
  const wanted = normalizedText(phrase);
  return wanted !== "" && ` ${value.text} `.includes(` ${wanted} `);
}

export function garmentFamilies(value: Tokenized): string[] {
  const families = Object.entries(GARMENT_ALIASES)
    .filter(([, aliases]) => aliases.some((alias) => value.set.has(alias)))
    .map(([family]) => family);
  return families.includes("legging") && containsPhrase(value, "calca legging")
    ? families.filter((family) => family !== "calca")
    : families;
}

export function audience(value: Tokenized): Audience {
  const gender = hasAny(value.set, FEMALE) && !hasAny(value.set, MALE)
    ? "female"
    : hasAny(value.set, MALE) && !hasAny(value.set, FEMALE)
      ? "male"
      : "unknown";
  const explicitAges = [
    hasAny(value.set, BABY) ? "baby" as const : null,
    hasAny(value.set, CHILD) ? "child" as const : null,
    hasAny(value.set, JUVENILE) ? "juvenile" as const : null,
    hasAny(value.set, ADULT) ? "adult" as const : null
  ].filter((age): age is Exclude<Audience["age"], "unknown"> => age !== null);
  const age = explicitAges.length === 1
    ? explicitAges[0]
    : "unknown";
  return { age, gender };
}

export function explicitPlus(value: Tokenized, apparelContext: boolean): boolean {
  if (containsPhrase(value, "plus size") || containsPhrase(value, "moda plus") || hasAny(value.set, PLUS)) return true;
  if (!apparelContext) return false;
  if (hasAny(value.set, PLUS_SIZES) || value.tokens.some((token) => /^g[1-9]\+?$/.test(token))) return true;
  return containsPhrase(value, "tamanho grande") || containsPhrase(value, "grade grande");
}

export function explicitRegular(value: Tokenized, apparelContext = true): boolean {
  const labeled = containsPhrase(value, "tamanho regular") || containsPhrase(value, "grade regular") ||
    containsPhrase(value, "tamanho padrao") || containsPhrase(value, "grade padrao");
  if (labeled) return true;
  if (!apparelContext || explicitPlus(value, apparelContext)) return false;
  return hasAny(value.set, REGULAR_SIZES);
}

function pocketPolarities(value: Tokenized): Array<"with" | "without"> {
  if (!value.set.has("bolso") && !value.set.has("bolsos")) return [];
  const negative = containsPhrase(value, "sem bolso") || containsPhrase(value, "sem bolsos") ||
    containsPhrase(value, "nao possui bolso") || containsPhrase(value, "nao possui bolsos") ||
    containsPhrase(value, "nao tem bolso") || containsPhrase(value, "nao tem bolsos");
  const positive = containsPhrase(value, "com bolso") || containsPhrase(value, "com bolsos");
  const polarities: Array<"with" | "without"> = [];
  if (positive || !negative) polarities.push("with");
  if (negative) polarities.push("without");
  return polarities;
}

function silhouetteKinds(value: Tokenized): string[] {
  return Object.entries(SILHOUETTES)
    .filter(([, aliases]) => hasAny(value.set, aliases))
    .map(([kind]) => kind);
}

function profileSilhouette(profile: ApparelOpportunityProfile): { kind: string | null; invalid: boolean } {
  const catalogKinds = new Set([profile.garmentType ?? "", ...profile.features
    .filter((feature) => feature.source === "catalog")
    .map((feature) => feature.value)]
    .flatMap((value) => silhouetteKinds(tokenize(value))));
  if (catalogKinds.size > 1) return { kind: null, invalid: true };
  if (catalogKinds.size === 1) return { kind: [...catalogKinds][0], invalid: false };
  const kinds = new Set(profile.features
    .filter((feature) => feature.source === "photo_observation" && feature.key === "silhouette")
    .flatMap((feature) => silhouetteKinds(tokenize(feature.value))));
  return kinds.size > 1
    ? { kind: null, invalid: true }
    : { kind: [...kinds][0] ?? null, invalid: false };
}

function assessment(included: ComparableDecision, primaryReason: ComparableReasonCode): ComparableAssessment {
  return {
    included,
    comparisonConfidence: included === null ? "low" : "high",
    primaryReason,
    reasons: [{ code: primaryReason, message: REASON_MESSAGES[primaryReason] }]
  };
}

function validCandidateIdentity(card: ComparableCard): boolean {
  if (typeof card.mlItemId === "string" && /^MLB\d{1,20}$/.test(card.mlItemId)) return true;
  if (typeof card.mlProductId === "string" && /^MLB[A-Z0-9_-]{1,80}$/i.test(card.mlProductId)) return true;
  if (typeof card.permalink !== "string") return false;
  try {
    const url = new URL(card.permalink);
    return url.protocol === "https:" && !url.username && !url.password &&
      (url.hostname === "mercadolivre.com.br" || url.hostname.endsWith(".mercadolivre.com.br"));
  } catch {
    return false;
  }
}

function profilePocket(profile: ApparelOpportunityProfile): { polarity: "with" | "without" | null; invalid: boolean } {
  const catalogValues = [profile.garmentType ?? "", ...profile.features
    .filter((feature) => feature.source === "catalog")
    .map((feature) => feature.value)];
  const catalogPolarities = new Set(catalogValues.flatMap((value) => pocketPolarities(tokenize(value))));
  if (catalogPolarities.size > 1) return { polarity: null, invalid: true };
  const catalogPolarity = [...catalogPolarities][0] as "with" | "without" | undefined;
  if (catalogPolarity) return { polarity: catalogPolarity, invalid: false };
  const observedPolarities = new Set(profile.features
    .filter((feature) => feature.source === "photo_observation" && feature.key === "pocket")
    .flatMap((feature) => pocketPolarities(tokenize(feature.value))));
  if (observedPolarities.size > 1) return { polarity: null, invalid: true };
  const observedPolarity = [...observedPolarities][0] as "with" | "without" | undefined;
  return { polarity: observedPolarity ?? null, invalid: false };
}

type CentralAxis = "waist" | "length" | "neckline";
type CentralFact = { axis: CentralAxis | "exact"; value: string };

function axisValues(axis: CentralAxis, value: Tokenized): string[] {
  const values: string[] = [];
  if (axis === "waist") {
    if (!value.set.has("cintura") && !value.set.has("cos")) return [];
    if (value.set.has("alta") || value.set.has("alto")) values.push("high");
    if (value.set.has("media") || value.set.has("medio")) values.push("medium");
    if (value.set.has("baixa") || value.set.has("baixo")) values.push("low");
    if (value.set.has("larga") || value.set.has("largo")) values.push("wide");
    if (value.set.has("estreita") || value.set.has("estreito")) values.push("narrow");
    return values;
  }
  if (axis === "length") {
    if (value.set.has("curta") || value.set.has("curto") || value.set.has("cropped")) values.push("short");
    if (value.set.has("media") || value.set.has("medio") || value.set.has("midi")) values.push("medium");
    if (value.set.has("longa") || value.set.has("longo")) values.push("long");
    if (value.set.has("joelho")) {
      if (value.set.has("acima")) values.push("above_knee");
      if (value.set.has("abaixo")) values.push("below_knee");
      if (!value.set.has("acima") && !value.set.has("abaixo")) values.push("knee");
    }
    return values;
  }
  if (!value.set.has("decote") && !value.set.has("gola")) return [];
  if (value.set.has("v")) values.push("v");
  if (value.set.has("redonda") || value.set.has("redondo")) values.push("round");
  if (value.set.has("quadrada") || value.set.has("quadrado")) values.push("square");
  if (value.set.has("alta") || value.set.has("alto")) values.push("high");
  if (value.set.has("canoa")) values.push("boat");
  if (value.set.has("polo")) values.push("polo");
  return values;
}

function centralFacts(profile: ApparelOpportunityProfile): { facts: CentralFact[]; invalid: boolean } {
  const catalogByAxis = new Map<CentralAxis, Set<string>>();
  const photoByAxis = new Map<CentralAxis, Set<string>>();
  const exact: CentralFact[] = [];
  const axes: CentralAxis[] = ["waist", "length", "neckline"];
  const catalogValues = [
    { value: profile.garmentType ?? "", exactFallback: false },
    ...profile.features
      .filter((feature) => feature.source === "catalog")
      .map((feature) => ({ value: feature.value, exactFallback: true }))
  ];
  for (const entry of catalogValues) {
    const value = tokenize(entry.value);
    for (const axis of axes) {
      const values = catalogByAxis.get(axis) ?? new Set<string>();
      for (const kind of axisValues(axis, value)) values.add(kind);
      if (values.size === 0) continue;
      catalogByAxis.set(axis, values);
    }
    if (entry.exactFallback && value.text) exact.push({ axis: "exact", value: value.text });
  }
  for (const feature of profile.features) {
    if (feature.source !== "photo_observation" || feature.key === "pocket" || feature.key === "silhouette") continue;
    const value = tokenize(feature.value);
    if (feature.key === "waist" || feature.key === "length" || feature.key === "neckline") {
      const kinds = axisValues(feature.key, value);
      if (kinds.length > 0) {
        const values = photoByAxis.get(feature.key) ?? new Set<string>();
        for (const kind of kinds) values.add(kind);
        photoByAxis.set(feature.key, values);
      } else if (value.text) exact.push({ axis: "exact", value: value.text });
    } else if (value.text) {
      exact.push({ axis: "exact", value: value.text });
    }
  }
  const facts: CentralFact[] = [];
  for (const axis of axes) {
    const catalog = catalogByAxis.get(axis);
    const selected = catalog?.size ? catalog : photoByAxis.get(axis);
    if (selected && selected.size > 1) return { facts: [], invalid: true };
    if (selected?.size === 1) facts.push({ axis, value: [...selected][0] });
  }
  facts.push(...exact);
  return { facts, invalid: false };
}

function profileAudience(profile: ApparelOpportunityProfile, garmentKnown: boolean): Audience & { plus: boolean; regular: boolean } {
  const value = tokenize(`${profile.audience ?? ""} ${profile.sizes.join(" ")}`);
  const parsed = audience(value);
  const plus = explicitPlus(value, garmentKnown);
  return {
    age: parsed.age,
    gender: parsed.gender,
    plus,
    regular: explicitRegular(value, garmentKnown)
  };
}

function classifyComparableSemantic(
  profile: ApparelOpportunityProfile,
  card: ComparableCard,
  requireMarketplaceFields: boolean
): ComparableAssessment {
  const profileGarment = tokenize(profile.garmentType);
  const expectedFamilies = garmentFamilies(profileGarment);
  const expectedPocket = profilePocket(profile);
  const expectedSilhouette = profileSilhouette(profile);
  const expectedCentralFacts = centralFacts(profile);
  const expectedAudience = profileAudience(profile, expectedFamilies.length === 1);
  if (!profile.productCode?.trim() || expectedFamilies.length !== 1 || !profile.audience?.trim() ||
    expectedPocket.invalid || expectedSilhouette.invalid || expectedCentralFacts.invalid ||
    (expectedAudience.plus && expectedAudience.regular)) {
    return assessment(null, "invalid_confirmed_profile");
  }
  if (requireMarketplaceFields) {
    if (!validCandidateIdentity(card)) return assessment(false, "invalid_candidate_identity");
    if (typeof card.price !== "number" || !Number.isFinite(card.price) || card.price <= 0) {
      return assessment(false, "invalid_price");
    }
  }

  const title = tokenize(card.title);
  if (hasAny(title.set, KIT) ||
    /\b(?:2|3|4|5|6|10|12)\s+(?:pecas|unidades|leggings|calcas|bermudas|shorts)\b/.test(title.text)) {
    return assessment(false, "kit_or_wholesale");
  }
  if (hasAny(title.set, USED)) return assessment(false, "wrong_condition");

  const candidateFamilies = garmentFamilies(title);
  if (candidateFamilies.length === 0) return assessment(null, "ambiguous_garment_type");
  if (candidateFamilies.length > 1) return assessment(null, "conflicting_garment_signals");
  if (candidateFamilies[0] !== expectedFamilies[0]) return assessment(false, "wrong_garment_type");

  const candidateAudience = audience(title);
  if (
    (expectedAudience.age !== "unknown" && candidateAudience.age !== "unknown" && expectedAudience.age !== candidateAudience.age) ||
    (expectedAudience.gender !== "unknown" && candidateAudience.gender !== "unknown" && expectedAudience.gender !== candidateAudience.gender)
  ) return assessment(false, "wrong_audience");

  const candidatePlus = explicitPlus(title, true);
  const candidateRegular = explicitRegular(title, true);
  if (candidatePlus && candidateRegular) return assessment(null, "conflicting_size_signals");
  if ((expectedAudience.plus && candidateRegular) || (expectedAudience.regular && candidatePlus)) {
    return assessment(false, "plus_size_mismatch");
  }
  if ((expectedAudience.age !== "unknown" && candidateAudience.age === "unknown") ||
    (expectedAudience.gender !== "unknown" && candidateAudience.gender === "unknown")) {
    return assessment(null, "ambiguous_audience");
  }
  if (expectedAudience.plus && !candidatePlus) return assessment(null, "ambiguous_plus_size");
  if (expectedAudience.regular && !candidateRegular) return assessment(null, "ambiguous_plus_size");

  const expectedFabric = tokenize(profile.fabricLine);
  const expectedFabricTokens = expectedFabric.tokens.filter((token) => FABRICS.has(token));
  const candidateFabricTokens = title.tokens.filter((token) => FABRICS.has(token));
  if (expectedFabricTokens.length > 0) {
    if (candidateFabricTokens.length === 0) return assessment(null, "ambiguous_fabric");
    if (!candidateFabricTokens.some((token) => expectedFabricTokens.includes(token))) {
      return assessment(null, "conflicting_fabric");
    }
  }

  if (profile.brandDemandSelected && profile.brand) {
    const brand = tokenize(profile.brand);
    if (!brand.tokens.every((token) => title.set.has(token))) return assessment(null, "ambiguous_brand_demand");
  }

  if (expectedPocket.polarity) {
    const actualPocket = pocketPolarities(title);
    if (actualPocket.length === 0) return assessment(null, "ambiguous_differentiator");
    if (actualPocket.length > 1) return assessment(null, "conflicting_differentiator");
    if (actualPocket[0] !== expectedPocket.polarity) return assessment(false, "conflicting_differentiator");
  }
  if (expectedSilhouette.kind) {
    const actualKinds = silhouetteKinds(title);
    if (actualKinds.length === 0) return assessment(null, "ambiguous_differentiator");
    if (actualKinds.length > 1) return assessment(null, "conflicting_differentiator");
    if (actualKinds[0] !== expectedSilhouette.kind) return assessment(false, "conflicting_differentiator");
  }
  for (const fact of expectedCentralFacts.facts) {
    if (fact.axis === "exact") {
      if (!containsPhrase(title, fact.value)) return assessment(null, "ambiguous_differentiator");
      continue;
    }
    const actual = axisValues(fact.axis, title);
    if (actual.length === 0) return assessment(null, "ambiguous_differentiator");
    if (actual.length > 1) return assessment(null, "conflicting_differentiator");
    if (actual[0] !== fact.value) return assessment(false, "conflicting_differentiator");
  }

  return assessment(true, "matching_garment");
}

export function classifyComparable(
  profile: ApparelOpportunityProfile,
  card: ComparableCard
): ComparableAssessment {
  return classifyComparableSemantic(profile, card, true);
}

export function classifyComparableSignal(
  profile: ApparelOpportunityProfile,
  title: string
): ComparableAssessment {
  return classifyComparableSemantic(profile, { title }, false);
}
