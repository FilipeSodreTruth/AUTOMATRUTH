import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";
export const PHOTO_FEATURE_KEYS = [
  "silhouette",
  "length",
  "neckline",
  "waist",
  "pocket",
  "visible_detail"
] as const;

export type PhotoFeatureKey = (typeof PHOTO_FEATURE_KEYS)[number];
export type FeatureConfidence = "high" | "medium" | "low";

export type CatalogProfileFeature = {
  value: string;
  source: "catalog";
  confidence: "high";
};

export type ProfileFeature = {
  key: PhotoFeatureKey;
  value: string;
  source: "photo_observation";
  confidence: FeatureConfidence;
};

export type ApparelOpportunityProfile = {
  productCode: string;
  brand: string | null;
  brandDemandSelected: boolean;
  garmentType: string | null;
  audience: string | null;
  fabricLine: string | null;
  sizes: string[];
  colors: string[];
  features: Array<CatalogProfileFeature | ProfileFeature>;
};

type CatalogProfileItem = {
  sourceCode?: string | null;
  brand?: string | null;
  segment?: string | null;
  garmentType?: string | null;
  fabricLine?: string | null;
  sizesJson?: string | null;
  colorsJson?: string | null;
  rawRow?: string | null;
};

const PROFILE_KEYS = new Set([
  "productCode",
  "brand",
  "brandDemandSelected",
  "garmentType",
  "audience",
  "fabricLine",
  "sizes",
  "colors",
  "features"
]);
const PHOTO_FEATURE_KEY_SET = new Set<string>(PHOTO_FEATURE_KEYS);
const CONFIDENCES = new Set<string>(["high", "medium", "low"]);
const FORBIDDEN_VISUAL_CLAIMS = [
  /\b(algod[aã]o|cotton|poli[eé]ster|poliamida|elastano|viscose|linho|l[aã]|seda|nylon|suplex|lycra|microfibra)\b/i,
  /\b(tecido|material|composi[cç][aã]o|fibra)\b/i,
  /\b(dry\s*fit|tecnologia|tecnol[oó]gic[oa]|prote[cç][aã]o\s*uv|uv\s*\d*|zero\s*transpar[eê]ncia)\b/i,
  /\b(imperme[aá]vel|antibacterian[oa]|t[eé]rmic[oa]|respir[aá]vel|compress[aã]o|alta\s*performance)\b/i,
  /\b(lav[aá]vel|lavagem|lavar|m[aá]quina\s*de\s*lavar|secadora)\b/i,
  /\b(certifica[cç][aã]o|certificad[oa]|inmetro|oeko[\s-]*tex|selo\s*(?:verde|ecol[oó]gico|de\s*qualidade)|sustent[aá]vel)\b/i,
  /\b(malha|canelad[oa]|seca\s+r[aá]pido|secagem\s+r[aá]pida)\b/i
];
const BRANDING_CLAIM = /\b(marca|logo|logotipo|branding|etiqueta\s+de\s+marca)\b/i;
const PHOTO_VALUE_ALLOWLIST: Record<PhotoFeatureKey, RegExp> = {
  silhouette: /^(?:modelagem\s+)?(?:reta|justa|ajustada|solta|ampla|slim|oversized|evas[eê]|acinturada)$/i,
  length: /^(?:comprimento\s+)?(?:curt[oa]|m[eé]di[oa]|midi|long[oa]|cropped|at[eé]\s+o\s+joelho|acima\s+do\s+joelho|abaixo\s+do\s+joelho|3\/4)$/i,
  neckline: /^(?:(?:decote|gola)\s+)?(?:em\s+)?(?:v|redond[oa]|quadrad[oa]|alt[oa]|canoa|polo|ombro\s+a\s+ombro)$/i,
  waist: /^(?:(?:cintura|c[oó]s)\s+)(?:alta|m[eé]dia|baixa|alto|m[eé]dio|baixo|largo|estreito)$/i,
  pocket: /^(?:(?:com|sem|um|dois|duas)\s+)?bolsos?(?:\s+(?:lateral|laterais|frontal|frontais|traseiro|traseiros|traseira|traseiras))?$/i,
  visible_detail: /^(?:recorte\s+(?:lateral|frontal|traseiro)|costura\s+aparente|fenda\s+(?:lateral|frontal|traseira)|pregas?|franzid[oa]|babado|drapead[oa]|listras?|estampa\s+(?:floral|geom[eé]trica)|detalhe\s+(?:lateral|frontal|traseiro))$/i
};

export class ProfileValidationError extends Error {}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function nullableText(value: unknown): string | null {
  const cleaned = cleanText(value);
  return cleaned || null;
}

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string")) return [];
    return parsed.map(cleanText).filter(Boolean);
  } catch {
    return [];
  }
}

function catalogNotes(raw: string | null | undefined): CatalogProfileFeature[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const notes = cleanText((parsed as Record<string, unknown>).notes);
    return notes ? [{ value: notes, source: "catalog", confidence: "high" }] : [];
  } catch {
    return [];
  }
}

export function buildCatalogProfile(item: CatalogProfileItem): ApparelOpportunityProfile {
  return {
    productCode: cleanText(item.sourceCode),
    brand: nullableText(item.brand),
    brandDemandSelected: false,
    garmentType: nullableText(item.garmentType),
    audience: nullableText(item.segment),
    fabricLine: nullableText(item.fabricLine),
    sizes: parseStringArray(item.sizesJson),
    colors: parseStringArray(item.colorsJson),
    features: catalogNotes(item.rawRow)
  };
}

function normalizedForComparison(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

type PocketPolarity = "positive" | "negative";

function pocketPolarity(value: string): PocketPolarity | null {
  const normalized = ` ${normalizedForComparison(value).replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (/\b(?:sem bolso|sem bolsos|nao possui bolso|nao possui bolsos|nao tem bolso|nao tem bolsos)\b/.test(normalized)) {
    return "negative";
  }
  return /\bbolsos?\b/.test(normalized) ? "positive" : null;
}

export function allowedPhotoFeature(
  value: unknown,
  profile?: ApparelOpportunityProfile,
  key: PhotoFeatureKey = "visible_detail"
): boolean {
  const cleaned = cleanText(value);
  if (!cleaned || cleaned.length > 120 || FORBIDDEN_VISUAL_CLAIMS.some((pattern) => pattern.test(cleaned))) {
    return false;
  }
  if (BRANDING_CLAIM.test(cleaned)) {
    if (key !== "visible_detail") return false;
    const brand = cleanText(profile?.brand);
    if (!brand || !normalizedForComparison(cleaned).includes(normalizedForComparison(brand))) return false;
    return normalizedForComparison(cleaned) === `logo ${normalizedForComparison(brand)}`;
  }
  return PHOTO_VALUE_ALLOWLIST[key].test(cleaned);
}

function validatePhotoFeature(value: unknown, profile: ApparelOpportunityProfile): ProfileFeature {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ProfileValidationError("Observacao visual invalida.");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 4 || keys.some((key) => !["key", "value", "source", "confidence"].includes(key))) {
    throw new ProfileValidationError("Observacao visual contem campos desconhecidos.");
  }
  if (typeof record.key !== "string" || !PHOTO_FEATURE_KEY_SET.has(record.key)) {
    throw new ProfileValidationError("Chave de observacao visual invalida.");
  }
  if (record.source !== "photo_observation") {
    throw new ProfileValidationError("Fonte de observacao visual invalida.");
  }
  if (typeof record.confidence !== "string" || !CONFIDENCES.has(record.confidence)) {
    throw new ProfileValidationError("Confianca de observacao visual invalida.");
  }
  const cleaned = cleanText(record.value);
  if (!allowedPhotoFeature(cleaned, profile, record.key as PhotoFeatureKey)) {
    throw new ProfileValidationError("A observacao visual contem claim nao permitido.");
  }
  return {
    key: record.key as PhotoFeatureKey,
    value: cleaned,
    source: "photo_observation",
    confidence: record.confidence as FeatureConfidence
  };
}

export function mergeProfile(
  catalogProfile: ApparelOpportunityProfile,
  observations: readonly unknown[]
): ApparelOpportunityProfile {
  const features = [...catalogProfile.features];
  const seen = new Set(features.map((feature) => `${"key" in feature ? feature.key : "catalog"}\0${feature.value.toLowerCase()}`));
  const catalogPocketPolarities = new Set([
    pocketPolarity(catalogProfile.garmentType ?? ""),
    ...features.filter((feature) => feature.source === "catalog").map((feature) => pocketPolarity(feature.value))
  ].filter((polarity): polarity is PocketPolarity => polarity !== null));
  if (catalogPocketPolarities.size > 1) {
    throw new ProfileValidationError("Fatos de bolso do catalogo possuem polaridades contraditorias.");
  }
  const catalogPocketPolarity = [...catalogPocketPolarities][0] ?? null;
  let observedPocketPolarity: PocketPolarity | null = null;
  for (const observation of observations) {
    const validated = validatePhotoFeature(observation, catalogProfile);
    if (validated.key === "pocket") {
      const nextPolarity = pocketPolarity(validated.value);
      if (!nextPolarity) throw new ProfileValidationError("Observacao de bolso invalida.");
      if (catalogPocketPolarity && catalogPocketPolarity !== nextPolarity) continue;
      if (observedPocketPolarity && observedPocketPolarity !== nextPolarity) {
        throw new ProfileValidationError("Observacoes de bolso possuem polaridades contraditorias.");
      }
      observedPocketPolarity = nextPolarity;
    }
    const identity = `${validated.key}\0${validated.value.toLowerCase()}`;
    if (!seen.has(identity)) {
      features.push(validated);
      seen.add(identity);
    }
  }
  return { ...catalogProfile, features };
}

function sameStringArray(actual: unknown, expected: string[]): boolean {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    actual.every((entry, index) => entry === expected[index]);
}

function sameCatalogFeatures(actual: unknown[], expected: CatalogProfileFeature[]): boolean {
  if (actual.length < expected.length) return false;
  return expected.every((feature, index) => {
    const candidate = actual[index];
    return Boolean(candidate) && typeof candidate === "object" && !Array.isArray(candidate) &&
      Object.keys(candidate as object).length === 3 &&
      (candidate as CatalogProfileFeature).value === feature.value &&
      (candidate as CatalogProfileFeature).source === "catalog" &&
      (candidate as CatalogProfileFeature).confidence === "high";
  });
}

export function validateConfirmedProfile(
  base: ApparelOpportunityProfile,
  submitted: unknown
): ApparelOpportunityProfile {
  if (!submitted || typeof submitted !== "object" || Array.isArray(submitted)) {
    throw new ProfileValidationError("Perfil confirmado invalido.");
  }
  const record = submitted as Record<string, unknown>;
  if (Object.keys(record).length !== PROFILE_KEYS.size || Object.keys(record).some((key) => !PROFILE_KEYS.has(key))) {
    throw new ProfileValidationError("Perfil confirmado incompleto ou com campos desconhecidos.");
  }
  if (!base.productCode || !base.garmentType || !base.audience) {
    throw new ProfileValidationError("O catalogo nao possui produto, peca e publico suficientes para confirmar o perfil.");
  }
  if (
    record.productCode !== base.productCode ||
    record.brand !== base.brand ||
    record.garmentType !== base.garmentType ||
    record.audience !== base.audience ||
    record.fabricLine !== base.fabricLine ||
    !sameStringArray(record.sizes, base.sizes) ||
    !sameStringArray(record.colors, base.colors)
  ) {
    throw new ProfileValidationError("Fatos do catalogo nao podem ser alterados.");
  }
  if (typeof record.brandDemandSelected !== "boolean") {
    throw new ProfileValidationError("Selecao de demanda da marca invalida.");
  }
  if (!Array.isArray(record.features)) throw new ProfileValidationError("Observacoes do perfil invalidas.");
  const catalogFeatures = base.features.filter((feature): feature is CatalogProfileFeature => feature.source === "catalog");
  if (!sameCatalogFeatures(record.features, catalogFeatures)) {
    throw new ProfileValidationError("Evidencias do catalogo nao podem ser removidas ou alteradas.");
  }
  const observations = record.features.slice(catalogFeatures.length);
  if (observations.some((feature) => !feature || typeof feature !== "object" || (feature as { source?: unknown }).source !== "photo_observation")) {
    throw new ProfileValidationError("Observacoes confirmadas possuem fonte invalida.");
  }
  return {
    ...mergeProfile(base, observations),
    brandDemandSelected: record.brandDemandSelected
  };
}

const PROFILE_VISION_INSTRUCTION = `Analise somente elementos visiveis da roupa. Responda apenas um array JSON, sem markdown. Cada item deve ter exatamente {"key":"silhouette|length|neckline|waist|pocket|visible_detail","value":"texto curto em pt-BR","source":"photo_observation","confidence":"high|medium|low"}. Nao declare material, tecido, composicao, tecnologia, desempenho, protecao UV, transparencia, marca nao informada, lavagem ou certificacao. Se nada for seguro, responda [].`;

export async function suggestPhotoFeatures(
  profile: ApparelOpportunityProfile,
  photoUrl: string
): Promise<ProfileFeature[]> {
  const matched = /^data:image\/(?:png|jpeg|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(photoUrl);
  const encoded = matched?.[1] ?? "";
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const decodedBytes = Math.floor(encoded.length * 3 / 4) - padding;
  if (!matched || decodedBytes <= 0 || decodedBytes > 12_582_912) {
    throw new ProfileValidationError("A sugestao visual exige bytes de imagem privados em data URL.");
  }
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) return [];
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = modeloDaTarefa("AI_MODEL_OPORTUNIDADES");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 30_000: GLM + variacao de provedor
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria Mercado Livre"
      },
      body: JSON.stringify({
        model,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: `${PROFILE_VISION_INSTRUCTION}\nPeca do catalogo: ${profile.garmentType ?? "nao informada"}. Marca confirmada: ${profile.brand ?? "nao informada"}.` },
            { type: "image_url", image_url: { url: photoUrl } }
          ]
        }],
        temperature: 0.1,
        max_tokens: orcamentoTokens(500),
        ...PARAMS_RACIOCINIO
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error(`Falha do provedor visual (${response.status}).`);
  const raw: unknown = await response.json();
  const content = cleanText((raw as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content);
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new ProfileValidationError("O provedor visual retornou JSON invalido.");
  }
  if (!Array.isArray(parsed)) throw new ProfileValidationError("O provedor visual retornou formato invalido.");
  const migratedProviderFeatures = parsed.map((feature) => {
    if (!feature || typeof feature !== "object" || Array.isArray(feature)) return feature;
    const record = feature as Record<string, unknown>;
    return record.key === "modeling" ? { ...record, key: "silhouette" } : feature;
  });
  return mergeProfile({ ...profile, features: [] }, migratedProviderFeatures).features as ProfileFeature[];
}
