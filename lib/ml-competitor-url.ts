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
