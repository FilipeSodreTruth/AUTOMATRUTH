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
