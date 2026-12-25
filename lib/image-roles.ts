export type ImageRole = "photographic" | "text";
import { FURNITURE_IMAGE_SET } from "../scripts/furniture-image-set.mjs";

export const FURNITURE_SLOTS: readonly string[] = FURNITURE_IMAGE_SET.map((item) => item.key);
export const GENERATED_SLOTS: readonly string[] = [
  "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada", ...FURNITURE_SLOTS,
];

// Ordem canonica dos 4 slots (mesma do robo / codex-image-lib).
export const ALL_SLOTS = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"] as const;

// Slots EXTRAS opcionais (5/6): nascem da categoria do produto (ProductCategory,
// ver lib/product-category-images.ts) - cada categoria com needsExtraPhotos tem 2
// fotos de referencia proprias, aplicadas a todo produto dela. Nunca gerados
// automaticamente pra todo produto; por isso ficam FORA de ALL_SLOTS/TEXT_SLOTS,
// que disparam a geracao universal do worker.
export const REFERENCE_SLOTS = ["5-referencia-1", "6-referencia-2"] as const;

// Slot EXTRA desenhado por codigo (conjunto roupa, ver lib/image-sets.ts): a
// tabela de medidas que o operador digita. Fica FORA de ALL_SLOTS pelo mesmo
// motivo dos slots de referencia - e imagem a mais, nao uma das 4 obrigatorias.
export const SIZE_CHART_SLOT = "tabela-medidas";

// Ponto unico de "este slot entra na contagem de fotos obrigatorias?".
// Referencias IA e uploads extra podem completar a meta do projeto. Projetos
// antigos continuam exigindo quatro no total; novos exigem seis. Tabela de medidas
// nunca conta.

export function countsAsRequiredPhoto(
  slot: string | null | undefined,
  requiredCountOrImageSet: number | string | null | undefined = 4,
  imageSetOrRequiredCount?: string | number | null,
): boolean {
  const imageSet = typeof requiredCountOrImageSet === "string" ? requiredCountOrImageSet
    : typeof imageSetOrRequiredCount === "string" ? imageSetOrRequiredCount : "padrao";
  const requiredPhotoCount = typeof requiredCountOrImageSet === "number" ? requiredCountOrImageSet
    : typeof imageSetOrRequiredCount === "number" ? imageSetOrRequiredCount : 4;
  if (imageSet === "moveis") return FURNITURE_SLOTS.includes(slot ?? "") || /^extra-\d+$/.test(slot ?? "");
  if (FURNITURE_SLOTS.includes(slot ?? "") || slot === SIZE_CHART_SLOT) return false;
  if ((REFERENCE_SLOTS as readonly string[]).includes(slot ?? "")) return requiredPhotoCount >= 6;
  return true;
}

// A fila histórica conta referências opcionais, enquanto os gates de exportação
// usam a meta configurada. Cada conjunto só conta suas próprias fotos.
export function countsTowardsPhotoStatus(slot: string | null | undefined, imageSet = "padrao"): boolean {
  if (imageSet === "moveis") return countsAsRequiredPhoto(slot, imageSet);
  return slot !== SIZE_CHART_SLOT && !FURNITURE_SLOTS.includes(slot ?? "");
}

export const IMAGE_ROLES: Record<string, ImageRole> = {
  "1-fundo-branco": "photographic",
  "4-ambientada": "photographic",
  "2-especificacoes": "text",
  "3-avaliacoes": "text",
  ...Object.fromEntries(FURNITURE_IMAGE_SET.map((item) => [item.key, item.withGraphics ? "text" : "photographic"])) as Record<string, ImageRole>,
};

export const ROLE_DEFAULTS: Record<ImageRole, { model: string; quality: string }> = {
  photographic: { model: "gpt-image-2.5-sunburst", quality: "medium" },
  text: { model: "gpt-image-2.5-sunburst", quality: "medium" },
};

export const PHOTOGRAPHIC_SLOTS = ALL_SLOTS.filter((s) => IMAGE_ROLES[s] === "photographic");
export const TEXT_SLOTS = ALL_SLOTS.filter((s) => IMAGE_ROLES[s] === "text");

export function slotRole(slot: string): ImageRole | null {
  return IMAGE_ROLES[slot] ?? null;
}

// Modelo/qualidade por slot: cards de texto e fotos usam contas de env
// separadas porque erram coisas diferentes (texto: acento; foto: fidelidade).
export function modelForSlot(slot: string): { model: string; quality: string } {
  const role = slotRole(slot) ?? "text";
  if (role === "photographic") {
    return {
      model: process.env.OPENAI_IMAGE_MODEL_PHOTO || ROLE_DEFAULTS.photographic.model,
      quality: process.env.OPENAI_IMAGE_QUALITY_PHOTO || ROLE_DEFAULTS.photographic.quality,
    };
  }
  return {
    model: process.env.OPENAI_IMAGE_MODEL_TEXT || ROLE_DEFAULTS.text.model,
    quality: process.env.OPENAI_IMAGE_QUALITY_TEXT || ROLE_DEFAULTS.text.quality,
  };
}

// Resolve o filtro de slots do /pending. Sem filtro = os 4 (compat). Por papeis
// (csv de "photographic"/"text") ou por slots explicitos (csv). Sempre devolve na
// ordem canonica e sem invalidos.
export function requestedSlots(rolesParam?: string | null, slotsParam?: string | null): string[] {
  const explicit = String(slotsParam || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (explicit.length) return ALL_SLOTS.filter((s) => explicit.includes(s));

  const roles = String(rolesParam || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!roles.length) return [...ALL_SLOTS];
  return ALL_SLOTS.filter((s) => roles.includes(IMAGE_ROLES[s]));
}
