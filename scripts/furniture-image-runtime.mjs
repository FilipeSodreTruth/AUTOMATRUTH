import { FURNITURE_IMAGE_SET } from "./furniture-image-set.mjs";

const furnitureKeys = new Set(FURNITURE_IMAGE_SET.map((image) => image.key));
const furnitureGraphicKeys = new Set(FURNITURE_IMAGE_SET.slice(2).map((image) => image.key));

export function productReferenceLimit(imageSet, override) {
  const requested = Number(override);
  const fallback = imageSet === "moveis" ? 6 : 3;
  const limit = Number.isSafeInteger(requested) && requested > 0 ? requested : fallback;
  return imageSet === "moveis" ? Math.min(6, limit) : limit;
}

// Guias são anexos de composição dos quatro slots gráficos, nunca geometria.
export function furnitureStyleReferenceUrl(slot, references) {
  if (!furnitureGraphicKeys.has(slot)) return null;
  const url = references?.[slot];
  return typeof url === "string" && url.trim() ? url : null;
}

// Mantém as fotos automáticas e extras dos projetos antigos. Móveis é
// um conjunto automático completo, não uma coleção de extras por referência.
export function robotImageJobs(catalog, wantedKeys, imageSet) {
  return catalog.filter((image) => wantedKeys.includes(image.key)
    && (imageSet === "moveis" ? furnitureKeys.has(image.key) : true));
}

// null = fluxo normal de referências; [] = dependência ausente, não gerar.
export function furnitureReferenceUrls(slot, hoverBaseUrl) {
  if (slot !== "2-moveis-ambientada") return null;
  return typeof hoverBaseUrl === "string" && /^https?:\/\//i.test(hoverBaseUrl) ? [hoverBaseUrl] : [];
}
