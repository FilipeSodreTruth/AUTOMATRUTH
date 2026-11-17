import { FURNITURE_IMAGE_SET } from "./furniture-image-set.mjs";

const furnitureKeys = new Set(FURNITURE_IMAGE_SET.map((image) => image.key));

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
