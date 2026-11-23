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

// Escolha por produto, sem alterar CODEX_MODEL global entre conjuntos.
export function codexModelFor(imageSet, override) {
  return override?.trim() || (imageSet === "moveis" ? "gpt-6.2-sol" : "gpt-5.6-terra");
}

export function furnitureToolReferenceInstructions({ editing = false, styleReferenceCount = 0 } = {}) {
  return [
    "EXECUÇÃO DA FERRAMENTA: analise todas as imagens anexadas como contexto, mas a chamada imagegen aceita no máximo 5 imagens de referência. Não envie seis ou mais à ferramenta. Faça uma única chamada válida e gere a imagem, sem pedir novo envio.",
    editing
      ? "Use referenced_image_paths com até cinco arquivos e inclua obrigatoriamente a PRIMEIRA imagem, que é o alvo da edição. As demais são apoio; não substitua o alvo por elas. Não use num_last_images_to_include se isso excluir o alvo."
      : "Escolha as fotos reais mais pertinentes ao ângulo pedido, privilegiando a primeira foto do produto. Se usar num_last_images_to_include, nunca ultrapasse cinco nem o número de imagens anexadas.",
    ...(styleReferenceCount > 0 ? ["Inclua a ÚLTIMA imagem, guia visual de estilo, dentro desse limite de cinco. Em edição, a primeira imagem e a última guia devem estar presentes. A guia nunca fornece geometria, nomes, medidas ou atributos; selecione até três fotos reais adicionais para uma edição, ou até quatro para uma geração nova."] : []),
  ].join(" ");
}
