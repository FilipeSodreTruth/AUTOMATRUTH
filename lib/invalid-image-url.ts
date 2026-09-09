// Deteccao PURA de URL de imagem que sabidamente nao e foto publica, usada pelo
// diagnostico read-only de dados legados (scripts/diag-invalid-image-urls.ts).
// Mesma classificacao de `isRejectedImageSource` em lib/image-thumb.ts, aqui
// aplicada ao que ja esta gravado no banco. Nao apaga nem corrige nada: so
// aponta o que precisa de limpeza manual.

export function isSuspiciousPersistedImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value, "http://local.invalid");
    const host = url.hostname.toLowerCase();
    return url.pathname === "/_next/image" ||
      host === "orgbling.s3.amazonaws.com" ||
      host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
      host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
  } catch {
    return false;
  }
}

// Os campos de imagem do schema sao mistos: uns guardam UMA url em texto puro
// (manualPhotoUrl), outros um JSON de strings (ownImages) e o `pictures` do
// candidato guarda objetos {url|secure_url}. Le os tres formatos sem inventar
// valor: o que nao for string vira nada.
export function extractStoredImageUrls(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [raw];
    return parsed
      .map((item) => typeof item === "string" ? item : item?.secure_url || item?.url)
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
  } catch {
    return [raw];
  }
}
