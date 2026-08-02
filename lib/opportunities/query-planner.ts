import { allowedPhotoFeature, type ApparelOpportunityProfile } from "./profile";

export type PlannedQuery = {
  text: string;
  purpose: "tipo_publico" | "segmento_diferencial" | "tecido_linha" | "diferencial_confirmado" | "demanda_marca";
};

function normalized(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFC")
    .replace(/[‘’‚‛′‵ʼʻ`´]/g, "'")
    .replace(/[-‐‑‒–—―−﹘﹣－]/g, " ")
    .replace(/[“”„‟″‶]/g, " ")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function folded(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

const CORE_METRIC_LANGUAGE = new Set([
  "estimativa", "estimativas", "estimado", "estimada", "previsao", "previsoes",
  "venda", "vendas", "vendido", "vendida", "vendidos", "vendidas", "unidade", "unidades",
  "faturamento", "faturamentos", "faturou", "receita", "receitas", "volume", "volumes",
  "pedido", "pedidos", "comercializado", "comercializada", "comercializados", "comercializadas"
]);
const ASSOCIATED_METRIC_LANGUAGE = new Set([
  "r", "rs", "brl", "real", "reais", "k", "mil", "milhao", "milhoes", "mi",
  "mensal", "mensais", "mes", "meses", "diario", "diaria", "diarios", "diarias",
  "dia", "dias", "semanal", "semanais", "semana", "semanas", "anual", "anuais", "ano", "anos", "por"
]);
const FORMATTED_METRIC = /^\d+(?:[.,]\d+)?(?:k|m|mi)?$/;

function removeTokenSequence(tokens: string[], forbidden: string[]): string[] {
  if (!forbidden.length || forbidden.length > tokens.length) return tokens;
  const result: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const matches = forbidden.every((token, offset) => folded(tokens[index + offset] ?? "") === token);
    if (matches) index += forbidden.length;
    else result.push(tokens[index++]);
  }
  return result;
}

function safeSearchText(value: string | null | undefined, brand: string | null, allowBrand: boolean): string {
  let tokens = normalized(value).split(" ").filter(Boolean);
  const foldedTokens = tokens.map(folded);
  const containsCoreMetric = foldedTokens.some((token) => CORE_METRIC_LANGUAGE.has(token));
  const containsImplicitMetric = foldedTokens.some((token) => FORMATTED_METRIC.test(token)) &&
    foldedTokens.some((token) => ASSOCIATED_METRIC_LANGUAGE.has(token));
  if (containsCoreMetric || containsImplicitMetric) {
    tokens = tokens.filter((token) => {
      const canonical = folded(token);
      return !CORE_METRIC_LANGUAGE.has(canonical) &&
        !ASSOCIATED_METRIC_LANGUAGE.has(canonical) &&
        !FORMATTED_METRIC.test(canonical);
    });
  }
  if (!allowBrand && brand) {
    const brandTokens = normalized(brand).split(" ").filter(Boolean).map(folded);
    tokens = removeTokenSequence(tokens, brandTokens);
  }
  return tokens.join(" ");
}

function garmentTerm(profile: ApparelOpportunityProfile): string {
  const garment = safeSearchText(profile.garmentType, profile.brand, profile.brandDemandSelected);
  if (garment.includes("legging")) return "legging";
  return garment
    .replace(/\b(com|sem)\s+(bolso|manga|bojo)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function audienceTerms(profile: ApparelOpportunityProfile, garment: string): { full: string; segment: string; gender: string } {
  const audience = safeSearchText(profile.audience, profile.brand, profile.brandDemandSelected);
  const plus = audience.includes("plus size") ? "plus size" : "";
  const masculine = /masculin|homem/.test(audience);
  const feminine = /feminin|mulher/.test(audience) || (!masculine && ["legging", "saia", "vestido", "blusa"].includes(garment));
  const gender = masculine ? "masculina" : feminine ? "feminina" : "";
  const segment = plus || audience.replace(/\b(feminino|feminina|masculino|masculina)\b/g, "").trim();
  return { full: [gender, segment].filter(Boolean).join(" ") || audience, segment, gender };
}

type PocketPolarity = "with" | "without";

function pocketPolarity(value: string): PocketPolarity | null {
  const canonical = ` ${folded(normalized(value))} `;
  if (/\b(?:sem bolso|sem bolsos|nao possui bolso|nao possui bolsos|nao tem bolso|nao tem bolsos)\b/.test(canonical)) {
    return "without";
  }
  return /\bbolsos?\b/.test(canonical) ? "with" : null;
}

function featureTerms(profile: ApparelOpportunityProfile): { pocket: string; central: string } {
  const garment = safeSearchText(profile.garmentType, profile.brand, profile.brandDemandSelected);
  const catalogPocketValues = [
    garment,
    ...profile.features.filter((feature) => feature.source === "catalog")
      .map((feature) => safeSearchText(feature.value, profile.brand, profile.brandDemandSelected))
  ];
  const pocketFeatures = profile.features.filter((feature) => "key" in feature && feature.key === "pocket");
  const catalogPolarities = new Set(catalogPocketValues
    .map(pocketPolarity)
    .filter((polarity): polarity is PocketPolarity => polarity !== null));
  const photoPolarities = new Set(pocketFeatures
    .map((feature) => pocketPolarity(feature.value))
    .filter((polarity): polarity is PocketPolarity => polarity !== null));
  const catalogPolarity = catalogPolarities.size === 1 ? [...catalogPolarities][0] : null;
  const withoutPocket = catalogPolarity === "without" || (catalogPolarities.size === 0 && photoPolarities.has("without"));
  const hasPositivePocket = catalogPolarity === "with" ||
    (catalogPolarities.size === 0 && !photoPolarities.has("without") && photoPolarities.has("with"));
  const pocket = !withoutPocket && hasPositivePocket ? "bolso" : "";
  const central = profile.features.find((feature) => {
    if (!profile.brandDemandSelected && /\b(?:logo|marca)\b/.test(normalized(feature.value))) return false;
    const value = safeSearchText(feature.value, profile.brand, profile.brandDemandSelected);
    if (!value || value.includes("bolso")) return false;
    if (feature.source === "catalog") return true;
    return feature.confidence !== "low" && allowedPhotoFeature(feature.value, profile, feature.key);
  });
  return {
    pocket: withoutPocket ? "sem bolso" : pocket,
    central: central ? safeSearchText(central.value, profile.brand, profile.brandDemandSelected) : ""
  };
}

function addQuery(
  target: PlannedQuery[],
  seen: Set<string>,
  text: string,
  purpose: PlannedQuery["purpose"],
  profile: ApparelOpportunityProfile,
  allowBrand = false
): void {
  const clean = safeSearchText(text, profile.brand, allowBrand).split(" ").filter(Boolean).slice(0, 8).join(" ");
  const finalTokens = clean.split(" ").map(folded);
  const hasResidualMetric = finalTokens.some((token) => CORE_METRIC_LANGUAGE.has(token)) ||
    (finalTokens.some((token) => FORMATTED_METRIC.test(token)) &&
      finalTokens.some((token) => ASSOCIATED_METRIC_LANGUAGE.has(token)));
  if (!clean || hasResidualMetric || seen.has(clean) || target.length >= 5) return;
  target.push({ text: clean, purpose });
  seen.add(clean);
}

export function planResearchQueries(profile: ApparelOpportunityProfile): PlannedQuery[] {
  const garment = garmentTerm(profile);
  if (!garment) return [];
  const audience = audienceTerms(profile, garment);
  const features = featureTerms(profile);
  const fabric = safeSearchText(profile.fabricLine, profile.brand, profile.brandDemandSelected);
  const planned: PlannedQuery[] = [];
  const seen = new Set<string>();

  addQuery(planned, seen, `${garment} ${audience.full}`, "tipo_publico", profile);
  if (garment === "legging") {
    addQuery(planned, seen, `${garment} academia ${audience.segment} ${features.pocket}`, "segmento_diferencial", profile);
    addQuery(planned, seen, `calça ${garment} ${fabric} ${audience.gender} ${features.pocket}`, "tecido_linha", profile);
  } else {
    addQuery(planned, seen, `${garment} ${audience.full} ${features.pocket}`, "segmento_diferencial", profile);
    if (fabric) addQuery(planned, seen, `${garment} ${fabric} ${audience.gender}`, "tecido_linha", profile);
  }
  if (features.central) {
    addQuery(planned, seen, `${garment} ${features.central} ${audience.segment}`, "diferencial_confirmado", profile);
  }

  const synonym = garment === "legging" ? "calça" : garment === "camiseta" ? "blusa" : "peça";
  const fallbacks = [
    `${synonym} ${garment} ${audience.full}`,
    `vestuário ${garment} ${audience.full}`,
    `${garment} moda ${audience.full}`
  ];
  for (const fallback of fallbacks) {
    if (planned.length >= 3) break;
    addQuery(planned, seen, fallback, "tipo_publico", profile);
  }

  if (profile.brandDemandSelected && normalized(profile.brand)) {
    if (planned.length === 5) planned.pop();
    addQuery(planned, seen, `${garment} ${profile.brand} ${audience.segment}`, "demanda_marca", profile, true);
  }
  const final = planned.slice(0, 5);
  if (!profile.brandDemandSelected && profile.brand) {
    const brandTokens = normalized(profile.brand).split(" ").filter(Boolean).map(folded).join(" ");
    return final.filter((query) => !folded(query.text).includes(brandTokens));
  }
  return final;
}
