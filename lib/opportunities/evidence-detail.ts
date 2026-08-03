import { sanitizeOfficialEvidence } from "./evidence-safety";

export const EVIDENCE_DETAIL_MAX_BYTES = 128 * 1024;
const MAX_PUBLIC_CARDS = 60;

type EvidenceDetailResult =
  | { ok: true; payload: unknown; url: string | null }
  | { ok: false; code: "invalid" | "too_large" | "unsupported" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, maximum: number): string | null {
  return typeof value === "string" && value.length <= maximum ? value : null;
}

function canonicalUrl(value: string | null, source: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowedHost = source === "ml_official"
      ? host === "api.mercadolibre.com"
      : source === "public_page" && (host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br"));
    if (!allowedHost || url.protocol !== "https:" || url.username || url.password) return null;
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/u, url.pathname === "/" ? "/" : "");
  } catch {
    return null;
  }
}

function withoutSignedUrlDetails(value: unknown): unknown {
  if (typeof value === "string") {
    if (!/^https?:\/\//iu.test(value)) return value;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password) return null;
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) return value.map(withoutSignedUrlDetails);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, withoutSignedUrlDetails(child)]));
}

function safeOfficialRecord(parsed: unknown): unknown {
  const clean = withoutSignedUrlDetails(sanitizeOfficialEvidence(parsed));
  if (!isRecord(clean) || typeof clean.kind !== "string") return clean;
  const sourceEndpoint = boundedString(clean.sourceEndpoint, 512);
  return {
    ...(boundedString(clean.kind, 80) ? { kind: clean.kind } : {}),
    ...(sourceEndpoint && sourceEndpoint.startsWith("/") && !sourceEndpoint.includes("?")
      ? { sourceEndpoint }
      : {}),
    ...(boundedString(clean.availability, 80) ? { availability: clean.availability } : {}),
    ...(clean.httpStatus === null || (Number.isInteger(clean.httpStatus) && Number(clean.httpStatus) >= 100 && Number(clean.httpStatus) <= 599)
      ? { httpStatus: clean.httpStatus }
      : {}),
    ...(clean.errorCode === null || boundedString(clean.errorCode, 100) ? { errorCode: clean.errorCode } : {}),
    ...(boundedString(clean.capturedAt, 80) ? { capturedAt: clean.capturedAt } : {}),
    ...(clean.staleAt === null || boundedString(clean.staleAt, 80) ? { staleAt: clean.staleAt } : {}),
    ...(boundedString(clean.refreshPolicy, 40) ? { refreshPolicy: clean.refreshPolicy } : {}),
    ...(Object.hasOwn(clean, "rawPayload") ? { rawPayload: clean.rawPayload } : {}),
    ...(Array.isArray(clean.diagnostics)
      ? { diagnostics: clean.diagnostics.filter((entry): entry is string => typeof entry === "string").slice(0, 50).map((entry) => entry.slice(0, 300)) }
      : {})
  };
}

function publicCard(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const id = boundedString(value.id, 40);
  const title = boundedString(value.title, 300);
  if (!id || !/^MLB\d{1,20}$/u.test(id) || title === null ||
    typeof value.price !== "number" || !Number.isFinite(value.price) || value.price < 0 || value.price > 1_000_000 ||
    !Number.isInteger(value.position) || Number(value.position) < 1 || Number(value.position) > MAX_PUBLIC_CARDS) return null;
  const triState = (entry: unknown) => entry === null || typeof entry === "boolean";
  if (![value.sponsored, value.catalogListing, value.fullShipping, value.freeShipping].every(triState)) return null;
  const sellerId = value.sellerId === null || (typeof value.sellerId === "string" && /^\d{1,30}$/u.test(value.sellerId))
    ? value.sellerId
    : null;
  return {
    id,
    permalink: canonicalUrl(boundedString(value.permalink, 2_048), "public_page"),
    title,
    price: value.price,
    position: value.position,
    sponsored: value.sponsored,
    catalogListing: value.catalogListing,
    fullShipping: value.fullShipping,
    freeShipping: value.freeShipping,
    sellerId,
    rawText: boundedString(value.rawText, 2_000) ?? ""
  };
}

function safePublicSnapshot(parsed: unknown): unknown | null {
  if (!isRecord(parsed) || !Array.isArray(parsed.cards) || parsed.cards.length > MAX_PUBLIC_CARDS) return null;
  const cards = parsed.cards.map(publicCard);
  if (cards.some((card) => card === null)) return null;
  const queryIndex = Number.isInteger(parsed.queryIndex) && Number(parsed.queryIndex) >= 0 && Number(parsed.queryIndex) < 5
    ? parsed.queryIndex
    : null;
  const queryText = boundedString(parsed.queryText, 200);
  const clientCapturedAt = boundedString(parsed.clientCapturedAt, 80);
  if (queryIndex === null || queryText === null || clientCapturedAt === null) return null;
  return { queryIndex, queryText, clientCapturedAt, cards };
}

export function persistedEvidenceDetail(
  source: string,
  rawPayload: string | null,
  url: string | null
): EvidenceDetailResult {
  if (source !== "ml_official" && source !== "public_page") {
    return { ok: false, code: "unsupported" };
  }
  if (!rawPayload) return { ok: false, code: "invalid" };
  if (new TextEncoder().encode(rawPayload).byteLength > EVIDENCE_DETAIL_MAX_BYTES) {
    return { ok: false, code: "too_large" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return { ok: false, code: "invalid" };
  }
  const payload = source === "ml_official" ? safeOfficialRecord(parsed) : safePublicSnapshot(parsed);
  if (payload === null) return { ok: false, code: "invalid" };
  const serialized = JSON.stringify(payload);
  if (new TextEncoder().encode(serialized).byteLength > EVIDENCE_DETAIL_MAX_BYTES) {
    return { ok: false, code: "too_large" };
  }
  return { ok: true, payload, url: canonicalUrl(url, source) };
}
