import { MercadoLivreCandidate } from "@prisma/client";
import { fromJsonString } from "@/lib/json";

export function candidateImageUrls(candidate?: MercadoLivreCandidate | null) {
  if (!candidate) return [];

  const parsed = fromJsonString<any[]>(candidate.pictures, []);
  const urls = parsed
    .map((picture) => {
      if (typeof picture === "string") return picture;
      return picture?.secure_url || picture?.url;
    })
    .filter((url): url is string => Boolean(url));

  if (candidate.imageUrl) urls.unshift(candidate.imageUrl);
  return [...new Set(urls)];
}

// Aplica a SELECAO de fotos de referencia do usuario sobre as fotos disponiveis.
// `selectedJson` = ProductReview.referencePhotoUrls (JSON array de URLs escolhidas).
// Vazio/null = usa todas. Se a selecao nao casar com nenhuma disponivel (ex.: o
// anuncio mudou), cai para todas - nunca devolve lista vazia se ha fotos.
export function selectReferenceUrls(allPhotos: string[], selectedJson?: string | null): string[] {
  const selected = fromJsonString<string[]>(selectedJson, []).filter((url) => typeof url === "string" && url.trim());
  if (!selected.length) return allPhotos;
  const filtered = allPhotos.filter((url) => selected.includes(url));
  return filtered.length ? filtered : allPhotos;
}
