import type { ApparelOpportunityProfile } from "./profile";
import type { PlannedQuery } from "./query-planner";

const ML_API_BASE = "https://api.mercadolibre.com";
const MAX_QUERIES = 5;
const MAX_HIGHLIGHTS = 20;
const MAX_TRENDS = 50;
const DETAIL_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BODY_BYTES = 512 * 1024;

export type MlEvidenceResponse = {
  ok: boolean;
  status: number;
  body: unknown;
};

export type MlEvidenceFetch = (
  path: string,
  options?: {
    query?: Record<string, string | number | boolean | undefined | null>;
    auth?: boolean;
  }
) => Promise<MlEvidenceResponse>;

export type EvidenceAvailability =
  | "available"
  | "empty"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "provider_error"
  | "unavailable"
  | "timeout"
  | "non_json"
  | "body_too_large"
  | "schema_drift"
  | "invalid_category";

export type OfficialEvidenceRecord = {
  kind:
    | "category_discovery"
    | "category_detail"
    | "highlights"
    | "trends"
    | "product_detail"
    | "user_product_detail";
  evidenceKey: string;
  sourceEndpoint: string;
  url: string;
  availability: EvidenceAvailability;
  httpStatus: number | null;
  errorCode: string | null;
  capturedAt: string;
  staleAt: string | null;
  refreshPolicy: "next_run" | "seven_days";
  rawPayload: unknown | null;
};

export type OfficialHighlight = {
  id: string;
  position: number;
  type: "ITEM" | "PRODUCT" | "USER_PRODUCT";
  detail: {
    id: string;
    name: string | null;
    familyName: string | null;
    status: string | null;
    domainId: string | null;
    permalink: string | null;
  } | null;
  detailAvailability: EvidenceAvailability | "not_requested";
};

export type OfficialTrend = {
  keyword: string;
  url: string;
  rank: number;
  group: "growing" | "desired" | "popular";
  capturedAt: string;
  staleAt: string;
};

export type OfficialResearchResult = {
  siteId: "MLB";
  category: { id: string; name: string } | null;
  categoryStatus: "confirmed" | "ambiguous" | "unavailable" | "invalid";
  highlights: OfficialHighlight[];
  trends: OfficialTrend[];
  evidence: OfficialEvidenceRecord[];
  capturedAt: string;
};

export type CollectOfficialEvidenceInput = {
  profile: ApparelOpportunityProfile;
  queries: readonly PlannedQuery[];
  fetchMl: MlEvidenceFetch;
  siteId?: "MLB";
  capturedAt?: string | Date;
  timeoutMs?: number;
  maxBodyBytes?: number;
};

type EndpointContext = {
  fetchMl: MlEvidenceFetch;
  capturedAt: string;
  timeoutMs: number;
  maxBodyBytes: number;
};

type DiscoveryCandidate = { id: string; name: string };

class EndpointTimeoutError extends Error {}

const FORBIDDEN_RESPONSE_KEYS = new Set([
  "authorization",
  "proxy_authorization",
  "access_token",
  "refresh_token",
  "client_secret",
  "password",
  "cookie",
  "set_cookie",
  "sold_quantity",
  "soldquantity",
  "monthly_sales",
  "monthlysales",
  "sales_estimate",
  "salesestimate",
  "sales_estimates",
  "salesestimates"
]);

function canonicalKey(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[-\s]+/g, "_").toLowerCase();
}

function scrubResponse(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => scrubResponse(entry, seen));
  const clean: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (!FORBIDDEN_RESPONSE_KEYS.has(canonicalKey(key))) clean[key] = scrubResponse(child, seen);
  }
  return clean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value: unknown, maxLength = 300): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().replace(/\s+/g, " ");
  return clean && clean.length <= maxLength ? clean : null;
}

function isMlCategoryId(value: unknown): value is string {
  return typeof value === "string" && /^MLB\d+$/.test(value);
}

function providerAvailability(status: number): EvidenceAvailability {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_error";
  return "unavailable";
}

function providerErrorCode(availability: EvidenceAvailability): string {
  const codes: Partial<Record<EvidenceAvailability, string>> = {
    unauthorized: "provider_unauthorized",
    forbidden: "provider_forbidden",
    not_found: "provider_not_found",
    rate_limited: "provider_rate_limited",
    provider_error: "provider_error",
    unavailable: "provider_unavailable",
    timeout: "provider_timeout",
    non_json: "provider_non_json",
    body_too_large: "provider_body_too_large",
    schema_drift: "provider_schema_drift",
    invalid_category: "invalid_category"
  };
  return codes[availability] ?? "provider_unavailable";
}

function sourceUrl(path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  const url = new URL(path, ML_API_BASE);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new EndpointTimeoutError()), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function jsonSize(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? null : Buffer.byteLength(serialized, "utf8");
  } catch {
    return null;
  }
}

function looksLikeNonJson(body: unknown): boolean {
  if (typeof body === "string") return true;
  if (!isRecord(body) || Object.keys(body).length !== 1 || typeof body.text !== "string") return false;
  const text = body.text.trim().toLowerCase();
  return text.startsWith("<") || text.startsWith("<!doctype") || text.startsWith("<html");
}

function safeErrorPayload(body: unknown): unknown | null {
  if (!isRecord(body)) return null;
  const error = cleanString(body.error, 100);
  if (!error || !/^[a-z0-9._-]+$/i.test(error)) return null;
  return { error };
}

async function callEndpoint(
  context: EndpointContext,
  input: {
    kind: OfficialEvidenceRecord["kind"];
    evidenceKey: string;
    path: string;
    query?: Record<string, string | number | boolean | undefined | null>;
    staleAt?: string | null;
  }
): Promise<OfficialEvidenceRecord> {
  const base = {
    kind: input.kind,
    evidenceKey: input.evidenceKey,
    sourceEndpoint: input.path,
    url: sourceUrl(input.path, input.query),
    capturedAt: context.capturedAt,
    staleAt: input.staleAt ?? null,
    refreshPolicy: input.kind === "trends" ? "seven_days" as const : "next_run" as const
  };
  try {
    const response = await withTimeout(
      context.fetchMl(input.path, { query: input.query, auth: true }),
      context.timeoutMs
    );
    if (looksLikeNonJson(response.body)) {
      return {
        ...base,
        availability: "non_json",
        httpStatus: response.status,
        errorCode: providerErrorCode("non_json"),
        rawPayload: null
      };
    }
    const size = jsonSize(response.body);
    if (size === null) {
      return {
        ...base,
        availability: "schema_drift",
        httpStatus: response.status,
        errorCode: providerErrorCode("schema_drift"),
        rawPayload: null
      };
    }
    if (size > context.maxBodyBytes) {
      return {
        ...base,
        availability: "body_too_large",
        httpStatus: response.status,
        errorCode: providerErrorCode("body_too_large"),
        rawPayload: null
      };
    }
    if (!response.ok) {
      const availability = providerAvailability(response.status);
      return {
        ...base,
        availability,
        httpStatus: response.status,
        errorCode: providerErrorCode(availability),
        rawPayload: safeErrorPayload(response.body)
      };
    }
    return {
      ...base,
      availability: "available",
      httpStatus: response.status,
      errorCode: null,
      rawPayload: scrubResponse(response.body)
    };
  } catch (error) {
    const availability = error instanceof EndpointTimeoutError ? "timeout" : "unavailable";
    return {
      ...base,
      availability,
      httpStatus: null,
      errorCode: providerErrorCode(availability),
      rawPayload: null
    };
  }
}

function markEvidence(
  evidence: OfficialEvidenceRecord,
  availability: EvidenceAvailability
): OfficialEvidenceRecord {
  return {
    ...evidence,
    availability,
    errorCode: providerErrorCode(availability)
  };
}

function discoveryCandidate(evidence: OfficialEvidenceRecord): DiscoveryCandidate | null {
  if (evidence.availability !== "available" || !Array.isArray(evidence.rawPayload)) return null;
  if (evidence.rawPayload.length === 0) return null;
  const first = evidence.rawPayload[0];
  if (!isRecord(first) || !isMlCategoryId(first.category_id)) return null;
  const name = cleanString(first.category_name, 160);
  return name ? { id: first.category_id, name } : null;
}

function validCategoryDetail(
  evidence: OfficialEvidenceRecord,
  expectedId: string
): { id: string; name: string } | "schema_drift" | "invalid_category" | null {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) return null;
  const detail = evidence.rawPayload;
  if (detail.id !== expectedId || !isMlCategoryId(detail.id)) return "invalid_category";
  const name = cleanString(detail.name, 160);
  if (!name) return "schema_drift";
  if (detail.path_from_root !== undefined) {
    if (!Array.isArray(detail.path_from_root) || detail.path_from_root.length === 0) return "schema_drift";
    const pathIds = detail.path_from_root.map((entry) => isRecord(entry) ? entry.id : null);
    if (pathIds.some((id) => !isMlCategoryId(id)) || pathIds.at(-1) !== expectedId) {
      return "invalid_category";
    }
  }
  if (detail.children_categories !== undefined) {
    if (!Array.isArray(detail.children_categories)) return "schema_drift";
    if (detail.children_categories.length > 0) return "invalid_category";
  }
  return { id: expectedId, name };
}

function validOfficialPermalink(value: unknown): string | null {
  const raw = cleanString(value, 1_500);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "www.mercadolivre.com.br" && !url.hostname.endsWith(".mercadolivre.com.br")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeProductDetail(
  evidence: OfficialEvidenceRecord,
  expectedId: string
): OfficialHighlight["detail"] {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) return null;
  const body = evidence.rawPayload;
  if (body.id !== expectedId) return null;
  return {
    id: expectedId,
    name: cleanString(body.name, 300),
    familyName: cleanString(body.family_name, 300),
    status: cleanString(body.status, 80),
    domainId: cleanString(body.domain_id, 160),
    permalink: validOfficialPermalink(body.permalink)
  };
}

function normalizeHighlights(evidence: OfficialEvidenceRecord): Array<Omit<OfficialHighlight, "detail" | "detailAvailability">> {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) return [];
  const content = evidence.rawPayload.content;
  if (!Array.isArray(content)) return [];
  const normalized: Array<Omit<OfficialHighlight, "detail" | "detailAvailability">> = [];
  for (const entry of content.slice(0, MAX_HIGHLIGHTS)) {
    if (!isRecord(entry)) continue;
    const id = cleanString(entry.id, 100);
    const position = entry.position;
    const type = entry.type;
    if (!id || !Number.isInteger(position) || (position as number) < 1) continue;
    if (type !== "ITEM" && type !== "PRODUCT" && type !== "USER_PRODUCT") continue;
    normalized.push({ id, position: position as number, type });
  }
  return normalized;
}

function trendGroup(rank: number): OfficialTrend["group"] | null {
  if (rank >= 0 && rank <= 9) return "growing";
  if (rank >= 10 && rank <= 29) return "desired";
  if (rank >= 30 && rank <= 49) return "popular";
  return null;
}

function normalizeTrends(
  evidence: OfficialEvidenceRecord,
  capturedAt: string,
  staleAt: string
): OfficialTrend[] {
  if (evidence.availability !== "available" || !Array.isArray(evidence.rawPayload)) return [];
  const trends: Array<OfficialTrend & { responseIndex: number }> = [];
  for (const [responseIndex, entry] of evidence.rawPayload.slice(0, MAX_TRENDS).entries()) {
    if (!isRecord(entry)) continue;
    const explicitRank = Number.isInteger(entry.rank)
      ? entry.rank as number
      : Number.isInteger(entry.index)
        ? entry.index as number
        : responseIndex;
    const group = trendGroup(explicitRank);
    const keyword = cleanString(entry.keyword, 300);
    const url = validOfficialPermalink(entry.url);
    if (!group || !keyword || !url) continue;
    trends.push({ keyword, url, rank: explicitRank, group, capturedAt, staleAt, responseIndex });
  }
  return trends
    .sort((left, right) => left.rank - right.rank || left.responseIndex - right.responseIndex)
    .map(({ responseIndex: _responseIndex, ...trend }) => trend);
}

async function mapWithConcurrency<T, U>(
  input: readonly T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<U>
): Promise<U[]> {
  const output = new Array<U>(input.length);
  let cursor = 0;
  async function worker() {
    while (cursor < input.length) {
      const index = cursor++;
      output[index] = await mapper(input[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, input.length) }, () => worker()));
  return output;
}

function parsedCapturedAt(value: string | Date | undefined): string {
  const date = value === undefined ? new Date() : value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Data de captura invalida.");
  return date.toISOString();
}

function positiveLimit(value: number | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${label} invalido.`);
  return value;
}

export async function collectOfficialEvidence(
  input: CollectOfficialEvidenceInput
): Promise<OfficialResearchResult> {
  if ((input.siteId ?? "MLB") !== "MLB") throw new Error("Somente o site MLB e permitido nesta pesquisa.");
  const capturedAt = parsedCapturedAt(input.capturedAt);
  const staleAt = new Date(new Date(capturedAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const context: EndpointContext = {
    fetchMl: input.fetchMl,
    capturedAt,
    timeoutMs: positiveLimit(input.timeoutMs, DEFAULT_TIMEOUT_MS, "Timeout"),
    maxBodyBytes: positiveLimit(input.maxBodyBytes, DEFAULT_MAX_BODY_BYTES, "Limite de corpo")
  };
  const plannedQueries = input.queries
    .filter((query) => cleanString(query.text, 180) !== null)
    .slice(0, MAX_QUERIES);
  const discoveryEvidence: OfficialEvidenceRecord[] = [];
  const candidates: DiscoveryCandidate[] = [];

  for (const [index, query] of plannedQueries.entries()) {
    let evidence = await callEndpoint(context, {
      kind: "category_discovery",
      evidenceKey: `ml:category-discovery:${index}`,
      path: "/sites/MLB/domain_discovery/search",
      query: { q: query.text, limit: 3 }
    });
    const candidate = discoveryCandidate(evidence);
    if (evidence.availability === "available" && Array.isArray(evidence.rawPayload) && evidence.rawPayload.length === 0) {
      evidence = { ...evidence, availability: "empty", errorCode: null };
    } else if (evidence.availability === "available" && !candidate) {
      evidence = markEvidence(evidence, "schema_drift");
    }
    discoveryEvidence.push(evidence);
    if (candidate) candidates.push(candidate);
  }

  const distinctCategoryIds = [...new Set(candidates.map((candidate) => candidate.id))];
  if (distinctCategoryIds.length !== 1) {
    return {
      siteId: "MLB",
      category: null,
      categoryStatus: distinctCategoryIds.length > 1 ? "ambiguous" : "unavailable",
      highlights: [],
      trends: [],
      evidence: discoveryEvidence,
      capturedAt
    };
  }

  const categoryId = distinctCategoryIds[0];
  let categoryEvidence = await callEndpoint(context, {
    kind: "category_detail",
    evidenceKey: `ml:category:${categoryId}`,
    path: `/categories/${categoryId}`
  });
  const categoryResult = validCategoryDetail(categoryEvidence, categoryId);
  if (categoryResult === "schema_drift" || categoryResult === "invalid_category") {
    categoryEvidence = markEvidence(categoryEvidence, categoryResult);
  }
  if (!categoryResult || typeof categoryResult === "string") {
    return {
      siteId: "MLB",
      category: null,
      categoryStatus: typeof categoryResult === "string" ? "invalid" : "unavailable",
      highlights: [],
      trends: [],
      evidence: [...discoveryEvidence, categoryEvidence],
      capturedAt
    };
  }

  const [rawHighlightsEvidence, rawTrendsEvidence] = await Promise.all([
    callEndpoint(context, {
      kind: "highlights",
      evidenceKey: `ml:highlights:${categoryId}`,
      path: `/highlights/MLB/category/${categoryId}`
    }),
    callEndpoint(context, {
      kind: "trends",
      evidenceKey: `ml:trends:${categoryId}`,
      path: `/trends/MLB/${categoryId}`,
      staleAt
    })
  ]);

  let highlightsEvidence = rawHighlightsEvidence;
  const highlightRows = normalizeHighlights(highlightsEvidence);
  if (
    highlightsEvidence.availability === "available" &&
    (!isRecord(highlightsEvidence.rawPayload) || !Array.isArray(highlightsEvidence.rawPayload.content))
  ) {
    highlightsEvidence = markEvidence(highlightsEvidence, "schema_drift");
  }
  const trendsEvidence = rawTrendsEvidence.availability === "available" && !Array.isArray(rawTrendsEvidence.rawPayload)
    ? markEvidence(rawTrendsEvidence, "schema_drift")
    : rawTrendsEvidence;
  const detailResults = await mapWithConcurrency(highlightRows, DETAIL_CONCURRENCY, async (highlight) => {
    if (highlight.type === "ITEM") {
      return {
        highlight: { ...highlight, detail: null, detailAvailability: "not_requested" as const },
        evidence: null
      };
    }
    const userProduct = highlight.type === "USER_PRODUCT";
    const detailEvidence = await callEndpoint(context, {
      kind: userProduct ? "user_product_detail" : "product_detail",
      evidenceKey: `ml:${userProduct ? "user-product" : "product"}:${highlight.id}`,
      path: `/${userProduct ? "user-products" : "products"}/${encodeURIComponent(highlight.id)}`
    });
    const detail = normalizeProductDetail(detailEvidence, highlight.id);
    const finalEvidence = detailEvidence.availability === "available" && !detail
      ? markEvidence(detailEvidence, "schema_drift")
      : detailEvidence;
    return {
      highlight: {
        ...highlight,
        detail,
        detailAvailability: finalEvidence.availability
      },
      evidence: finalEvidence
    };
  });
  const highlights = detailResults.map((result) => result.highlight);
  const detailsEvidence = detailResults.flatMap((result) => result.evidence ? [result.evidence] : []);
  const trends = normalizeTrends(trendsEvidence, capturedAt, staleAt);

  return {
    siteId: "MLB",
    category: categoryResult,
    categoryStatus: "confirmed",
    highlights,
    trends,
    evidence: [
      ...discoveryEvidence,
      categoryEvidence,
      highlightsEvidence,
      trendsEvidence,
      ...detailsEvidence
    ],
    capturedAt
  };
}
