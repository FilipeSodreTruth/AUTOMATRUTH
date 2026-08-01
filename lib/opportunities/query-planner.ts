import { allowedPhotoFeature, type ApparelOpportunityProfile } from "./profile";

export type PlannedQuery = {
  text: string;
  purpose: "tipo_publico" | "segmento_diferencial" | "tecido_linha" | "diferencial_confirmado" | "demanda_marca";
};

function normalized(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFC")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}'-]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function folded(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

const SALES_LANGUAGE = new Set([
  "estimativa", "estimativas", "estimado", "estimada", "previsao", "previsoes",
  "venda", "vendas", "vendido", "vendida", "vendidos", "vendidas", "unidade", "unidades"
]);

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
  const containsSalesLanguage = tokens.some((token) => SALES_LANGUAGE.has(folded(token)));
  tokens = tokens.filter((token) => !SALES_LANGUAGE.has(folded(token)) && !(containsSalesLanguage && /^\d+$/.test(token)));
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

function featureTerms(profile: ApparelOpportunityProfile): { pocket: string; central: string } {
  const garment = safeSearchText(profile.garmentType, profile.brand, profile.brandDemandSelected);
  const pocketFeature = profile.features.find((feature) => "key" in feature && feature.key === "pocket");
  const pocketValue = normalized(pocketFeature?.value);
  const withoutPocket = garment.includes("sem bolso") || pocketValue.startsWith("sem bolso");
  const pocket = !withoutPocket && (garment.includes("com bolso") || Boolean(pocketFeature)) ? "bolso" : "";
  const central = profile.features.find((feature) => {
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
  if (!clean || seen.has(clean) || target.length >= 5) return;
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
