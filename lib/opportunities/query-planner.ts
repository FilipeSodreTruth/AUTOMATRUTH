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

function garmentTerm(profile: ApparelOpportunityProfile): string {
  const garment = normalized(profile.garmentType);
  if (garment.includes("legging")) return "legging";
  return garment
    .replace(/\b(com|sem)\s+(bolso|manga|bojo)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function audienceTerms(profile: ApparelOpportunityProfile, garment: string): { full: string; segment: string; gender: string } {
  const audience = normalized(profile.audience);
  const plus = audience.includes("plus size") ? "plus size" : "";
  const masculine = /masculin|homem/.test(audience);
  const feminine = /feminin|mulher/.test(audience) || (!masculine && ["legging", "saia", "vestido", "blusa"].includes(garment));
  const gender = masculine ? "masculina" : feminine ? "feminina" : "";
  const segment = plus || audience.replace(/\b(feminino|feminina|masculino|masculina)\b/g, "").trim();
  return { full: [gender, segment].filter(Boolean).join(" ") || audience, segment, gender };
}

function featureTerms(profile: ApparelOpportunityProfile): { pocket: string; central: string } {
  const garment = normalized(profile.garmentType);
  const pocketFeature = profile.features.find((feature) => "key" in feature && feature.key === "pocket");
  const pocketValue = normalized(pocketFeature?.value);
  const withoutPocket = garment.includes("sem bolso") || pocketValue.startsWith("sem bolso");
  const pocket = !withoutPocket && (garment.includes("com bolso") || Boolean(pocketFeature)) ? "bolso" : "";
  const brand = normalized(profile.brand);
  const central = profile.features.find((feature) => {
    const value = normalized(feature.value);
    if (!value || value.includes("bolso")) return false;
    if (!profile.brandDemandSelected && (value.includes("logo") || value.includes("marca") || (brand && value.includes(brand)))) {
      return false;
    }
    if (feature.source === "catalog") return true;
    return feature.confidence !== "low" && allowedPhotoFeature(feature.value, profile, feature.key);
  });
  return { pocket, central: normalized(central?.value) };
}

function addQuery(target: PlannedQuery[], seen: Set<string>, text: string, purpose: PlannedQuery["purpose"]): void {
  const clean = normalized(text).split(" ").filter(Boolean).slice(0, 8).join(" ");
  if (!clean || seen.has(clean) || target.length >= 5) return;
  target.push({ text: clean, purpose });
  seen.add(clean);
}

export function planResearchQueries(profile: ApparelOpportunityProfile): PlannedQuery[] {
  const garment = garmentTerm(profile);
  if (!garment) return [];
  const audience = audienceTerms(profile, garment);
  const features = featureTerms(profile);
  const fabric = normalized(profile.fabricLine);
  const planned: PlannedQuery[] = [];
  const seen = new Set<string>();

  addQuery(planned, seen, `${garment} ${audience.full}`, "tipo_publico");
  if (garment === "legging") {
    addQuery(planned, seen, `${garment} academia ${audience.segment} ${features.pocket}`, "segmento_diferencial");
    addQuery(planned, seen, `calça ${garment} ${fabric} ${audience.gender} ${features.pocket}`, "tecido_linha");
  } else {
    addQuery(planned, seen, `${garment} ${audience.full} ${features.pocket}`, "segmento_diferencial");
    if (fabric) addQuery(planned, seen, `${garment} ${fabric} ${audience.gender}`, "tecido_linha");
  }
  if (features.central) {
    addQuery(planned, seen, `${garment} ${features.central} ${audience.segment}`, "diferencial_confirmado");
  }

  const synonym = garment === "legging" ? "calça" : garment === "camiseta" ? "blusa" : "peça";
  const fallbacks = [
    `${synonym} ${garment} ${audience.full}`,
    `vestuário ${garment} ${audience.full}`,
    `${garment} moda ${audience.full}`
  ];
  for (const fallback of fallbacks) {
    if (planned.length >= 3) break;
    addQuery(planned, seen, fallback, "tipo_publico");
  }

  if (profile.brandDemandSelected && normalized(profile.brand)) {
    if (planned.length === 5) planned.pop();
    addQuery(planned, seen, `${garment} ${profile.brand} ${audience.segment}`, "demanda_marca");
  }
  return planned.slice(0, 5);
}
