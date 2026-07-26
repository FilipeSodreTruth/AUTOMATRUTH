export function isSafeMercadoLivrePermalink(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return (
      url.protocol === "https:" &&
      (hostname === "mercadolivre.com.br" || hostname.endsWith(".mercadolivre.com.br"))
    );
  } catch {
    return false;
  }
}

export function isMercadoLivreCatalogPermalink(value: string) {
  try {
    return /^\/p(?:\/|$)/i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

export function extractMlListingIdFromPermalink(value: string | null | undefined) {
  if (!isSafeMercadoLivrePermalink(value) || isMercadoLivreCatalogPermalink(value)) return null;
  try {
    return normalizeMlItemId(new URL(value).pathname);
  } catch {
    return null;
  }
}

export function normalizeMlItemId(value: unknown) {
  const match = String(value ?? "").trim().match(/^MLB-?(\d+)$/i);
  return match ? `MLB${match[1]}` : null;
}
