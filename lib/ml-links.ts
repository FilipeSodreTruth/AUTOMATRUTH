import { MercadoLivreCandidate } from "@prisma/client";
import { fromJsonString } from "@/lib/json";

type AnyRecord = Record<string, any>;

// Aceita candidato ENXUTO: a lista de produtos nao carrega rawData (57,9% do
// payload). Dos 49.367 candidatos do banco, ZERO dependem do rawData pro link -
// todos tem permalink, mlItemId ou mlProductId proprio.
export type CandidateLinkFields = Pick<MercadoLivreCandidate, "permalink" | "mlProductId" | "mlItemId" | "title" | "name"> & {
  rawData?: string | null;
};

export function resolveCandidateMainLink(candidate: CandidateLinkFields) {
  const raw = fromJsonString<AnyRecord>(candidate.rawData, {});
  const permalink = firstNonEmpty(candidate.permalink, raw.permalink, raw.link, raw.url);
  if (permalink) return String(permalink);

  const productId = normalizeProductId(
    firstNonEmpty(candidate.mlProductId, raw.product_id, raw.catalog_product_id, raw.id && looksLikeProductId(raw.id) ? raw.id : "")
  );
  if (productId) return buildProductUrl(productId);

  // Produto UNIVERSAL (/up/MLBU...): o "U" quebra o looksLikeProductId, entao
  // tratamos a parte antes de cair na busca por titulo (que abria a pagina errada).
  const universalId = normalizeUniversalId(firstNonEmpty(candidate.mlProductId, raw.universal_product_id, raw.id));
  if (universalId) return buildUniversalProductUrl(universalId);

  const itemId = normalizeItemId(
    firstNonEmpty(candidate.mlItemId, raw.item_id, raw.mlItemId, raw.id && looksLikeItemId(raw.id) ? raw.id : "")
  );
  if (itemId) return buildItemUrl(itemId);

  const title = firstNonEmpty(candidate.title, candidate.name, raw.title, raw.name);
  if (title) return `https://lista.mercadolivre.com.br/${encodeURIComponent(String(title))}`;
  return "";
}

export function buildItemUrl(itemId: string) {
  const normalized = normalizeItemId(itemId);
  if (!normalized) return "";
  const match = normalized.match(/^([A-Z]{3})(\d+)$/i);
  if (!match) return `https://produto.mercadolivre.com.br/${normalized}`;
  return `https://produto.mercadolivre.com.br/${match[1].toUpperCase()}-${match[2]}-_JM`;
}

export function buildProductUrl(productId: string) {
  const normalized = normalizeProductId(productId);
  if (!normalized) return "";
  return `https://www.mercadolivre.com.br/p/${normalized}`;
}

export function buildUniversalProductUrl(universalId: string) {
  const normalized = normalizeUniversalId(universalId);
  if (!normalized) return "";
  return `https://www.mercadolivre.com.br/up/${normalized}`;
}

function normalizeItemId(value: unknown) {
  const text = String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return looksLikeItemId(text) ? text : "";
}

function normalizeProductId(value: unknown) {
  const text = String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return looksLikeProductId(text) ? text : "";
}

function normalizeUniversalId(value: unknown) {
  const text = String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return looksLikeUniversalId(text) ? text : "";
}

function looksLikeItemId(value: unknown) {
  return /^ML[A-Z]\d{6,}$/i.test(String(value ?? ""));
}

function looksLikeProductId(value: unknown) {
  return /^ML[A-Z]\d{4,}$/i.test(String(value ?? ""));
}

// Produto universal do ML: MLBU + digitos (ex.: MLBU3806102483).
function looksLikeUniversalId(value: unknown) {
  return /^ML[A-Z]U\d{4,}$/i.test(String(value ?? ""));
}

function firstNonEmpty(...values: unknown[]) {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}
