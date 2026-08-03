import type { ApparelOpportunityProfile } from "./profile";
import type { PlannedQuery } from "./query-planner";
import { assertNoSensitiveFields, sanitizeOfficialEvidence } from "./evidence-safety";

const ML_API_BASE = "https://api.mercadolibre.com";
const MAX_QUERIES = 5;
const MAX_HIGHLIGHTS = 20;
const MAX_TRENDS = 50;
const DETAIL_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BODY_BYTES = 512 * 1024;
const HARD_MAX_TIMEOUT_MS = 30_000;
const HARD_MAX_BODY_BYTES = 1024 * 1024;

export type MlEvidenceResponse = {
  ok: boolean;
  status: number;
  body: unknown;
  errorType?: "body_too_large" | "aborted";
};

export type MlEvidenceFetch = (
  path: string,
  options: {
    query?: Record<string, string | number | boolean | undefined | null>;
    auth?: boolean;
    signal: AbortSignal;
    maxResponseBytes: number;
  }
) => Promise<MlEvidenceResponse>;

export type EvidenceAvailability =
  | "available"
  | "partial"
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
  diagnostics: string[];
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
  categoryOverride?: { id: string; confirmationHash: string };
  lookupEvidence?: (identity: OfficialEndpointIdentity) => Promise<OfficialEvidenceRecord | null>;
  beforeEndpoint?: (identity: OfficialEndpointIdentity) => Promise<void>;
  checkpointEvidence?: (evidence: OfficialEvidenceRecord, identity: OfficialEndpointIdentity) => Promise<void>;
};

export type OfficialEndpointIdentity = {
  kind: OfficialEvidenceRecord["kind"];
  evidenceKey: string;
  url: string;
  queryIndex: number | null;
};

type EndpointContext = {
  fetchMl: MlEvidenceFetch;
  capturedAt: string;
  timeoutMs: number;
  maxBodyBytes: number;
  lookupEvidence?: CollectOfficialEvidenceInput["lookupEvidence"];
  beforeEndpoint?: CollectOfficialEvidenceInput["beforeEndpoint"];
  checkpointEvidence?: CollectOfficialEvidenceInput["checkpointEvidence"];
  replayed: WeakSet<object>;
};

type DiscoveryCandidate = { id: string; name: string };

class EndpointTimeoutError extends Error {}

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
    partial: "provider_partial_schema",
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

function withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new EndpointTimeoutError());
      controller.abort();
    }, timeoutMs);
  });
  return Promise.race([operation(controller.signal), timeout]).finally(() => {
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
    queryIndex?: number | null;
  }
): Promise<OfficialEvidenceRecord> {
  const identity: OfficialEndpointIdentity = {
    kind: input.kind,
    evidenceKey: input.evidenceKey,
    url: sourceUrl(input.path, input.query),
    queryIndex: input.queryIndex ?? null
  };
  const replay = await context.lookupEvidence?.(identity);
  if (replay) {
    context.replayed.add(replay);
    return replay;
  }
  await context.beforeEndpoint?.(identity);
  const base = {
    kind: input.kind,
    evidenceKey: input.evidenceKey,
    sourceEndpoint: input.path,
    url: identity.url,
    capturedAt: context.capturedAt,
    staleAt: input.staleAt ?? null,
    refreshPolicy: input.kind === "trends" ? "seven_days" as const : "next_run" as const,
    diagnostics: [] as string[]
  };
  try {
    const response = await withTimeout(
      (signal) => context.fetchMl(input.path, {
        query: input.query,
        auth: true,
        signal,
        maxResponseBytes: context.maxBodyBytes
      }),
      context.timeoutMs
    );
    if (response.errorType === "body_too_large") {
      return {
        ...base,
        availability: "body_too_large",
        httpStatus: response.status,
        errorCode: providerErrorCode("body_too_large"),
        rawPayload: null
      };
    }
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
    const rawPayload = sanitizeOfficialEvidence(response.body);
    assertNoSensitiveFields(rawPayload);
    return {
      ...base,
      availability: "available",
      httpStatus: response.status,
      errorCode: null,
      rawPayload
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

async function checkpoint(
  context: EndpointContext,
  evidence: OfficialEvidenceRecord,
  queryIndex: number | null = null
): Promise<void> {
  if (context.replayed.has(evidence)) return;
  await context.checkpointEvidence?.(evidence, {
    kind: evidence.kind,
    evidenceKey: evidence.evidenceKey,
    url: evidence.url,
    queryIndex
  });
}

function markEvidence(
  evidence: OfficialEvidenceRecord,
  availability: EvidenceAvailability,
  diagnostics = evidence.diagnostics
): OfficialEvidenceRecord {
  return {
    ...evidence,
    availability,
    errorCode: providerErrorCode(availability),
    diagnostics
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
): {
  category: { id: string; name: string } | null;
  availability: "available" | "schema_drift" | "invalid_category" | null;
  diagnostics: string[];
} {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) {
    return { category: null, availability: null, diagnostics: [] };
  }
  const detail = evidence.rawPayload;
  if (detail.id !== expectedId || !isMlCategoryId(detail.id)) {
    return { category: null, availability: "invalid_category", diagnostics: ["category:id_mismatch"] };
  }
  const name = cleanString(detail.name, 160);
  if (!name) {
    return { category: null, availability: "schema_drift", diagnostics: ["category:missing_name"] };
  }
  if (!Array.isArray(detail.path_from_root) || detail.path_from_root.length === 0) {
    return { category: null, availability: "schema_drift", diagnostics: ["category:invalid_path_from_root"] };
  }
  if (!Array.isArray(detail.children_categories)) {
    return { category: null, availability: "schema_drift", diagnostics: ["category:invalid_children_categories"] };
  }
  const pathIds = detail.path_from_root.map((entry) => isRecord(entry) ? entry.id : null);
  if (pathIds.some((id) => !isMlCategoryId(id)) || pathIds.at(-1) !== expectedId) {
    return { category: null, availability: "invalid_category", diagnostics: ["category:path_mismatch"] };
  }
  if (detail.children_categories.length > 0) {
    return { category: null, availability: "invalid_category", diagnostics: ["category:not_leaf"] };
  }
  return { category: { id: expectedId, name }, availability: "available", diagnostics: [] };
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

function hasMeaningfulAttribute(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.some((attribute) => {
    if (!isRecord(attribute)) return false;
    return ["id", "name", "value", "value_id", "value_name"].some((field) => {
      const candidate = attribute[field];
      return cleanString(candidate, 300) !== null ||
        (typeof candidate === "number" && Number.isFinite(candidate));
    });
  });
}

function normalizeProductDetail(
  evidence: OfficialEvidenceRecord,
  expectedId: string,
  type: "PRODUCT" | "USER_PRODUCT"
): { detail: OfficialHighlight["detail"]; diagnostics: string[] } {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) {
    return { detail: null, diagnostics: [] };
  }
  const body = evidence.rawPayload;
  const validId = type === "PRODUCT" ? /^MLB\d+$/.test(expectedId) : /^MLBU\d+$/.test(expectedId);
  if (!validId || body.id !== expectedId) {
    return { detail: null, diagnostics: ["detail:invalid_id"] };
  }
  const name = cleanString(body.name, 300);
  const familyName = cleanString(body.family_name, 300);
  const domainId = cleanString(body.domain_id, 160);
  if (!name && !familyName && !domainId && !hasMeaningfulAttribute(body.attributes)) {
    return { detail: null, diagnostics: ["detail:missing_semantic_fields"] };
  }
  return {
    detail: {
      id: expectedId,
      name,
      familyName,
      status: cleanString(body.status, 80),
      domainId,
      permalink: validOfficialPermalink(body.permalink)
    },
    diagnostics: []
  };
}

type HighlightRow = Omit<OfficialHighlight, "detail" | "detailAvailability">;

function normalizeHighlights(evidence: OfficialEvidenceRecord): {
  rows: HighlightRow[];
  diagnostics: string[];
  inspected: number;
} {
  if (evidence.availability !== "available" || !isRecord(evidence.rawPayload)) {
    return { rows: [], diagnostics: [], inspected: 0 };
  }
  const content = evidence.rawPayload.content;
  if (!Array.isArray(content)) return { rows: [], diagnostics: ["content:invalid_array"], inspected: 0 };
  const rows: HighlightRow[] = [];
  const diagnostics: string[] = [];
  const inspectedEntries = content.slice(0, MAX_HIGHLIGHTS);
  for (const [index, entry] of inspectedEntries.entries()) {
    if (!isRecord(entry)) {
      diagnostics.push(`content[${index}]:invalid_entry`);
      continue;
    }
    const id = cleanString(entry.id, 100);
    const position = entry.position;
    const type = entry.type;
    if (type !== "ITEM" && type !== "PRODUCT" && type !== "USER_PRODUCT") {
      diagnostics.push(`content[${index}]:invalid_type`);
      continue;
    }
    const validId = type === "USER_PRODUCT"
      ? id !== null && /^MLBU\d+$/.test(id)
      : id !== null && /^MLB\d+$/.test(id);
    if (!validId) {
      diagnostics.push(`content[${index}]:${type === "PRODUCT" ? "invalid_product_id" : type === "USER_PRODUCT" ? "invalid_user_product_id" : "invalid_item_id"}`);
      continue;
    }
    if (!Number.isInteger(position) || (position as number) < 1 || (position as number) > MAX_HIGHLIGHTS) {
      diagnostics.push(`content[${index}]:invalid_position`);
      continue;
    }
    rows.push({ id: id as string, position: position as number, type });
  }
  return { rows, diagnostics, inspected: inspectedEntries.length };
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
): { rows: OfficialTrend[]; diagnostics: string[]; inspected: number } {
  if (evidence.availability !== "available" || !Array.isArray(evidence.rawPayload)) {
    return { rows: [], diagnostics: [], inspected: 0 };
  }
  const trends: Array<OfficialTrend & { responseIndex: number }> = [];
  const diagnostics: string[] = [];
  const inspectedEntries = evidence.rawPayload.slice(0, MAX_TRENDS);
  for (const [responseIndex, entry] of inspectedEntries.entries()) {
    if (!isRecord(entry)) {
      diagnostics.push(`trends[${responseIndex}]:invalid_entry`);
      continue;
    }
    let explicitRank = responseIndex;
    if (entry.rank !== undefined) {
      if (!Number.isInteger(entry.rank)) {
        diagnostics.push(`trends[${responseIndex}]:invalid_rank`);
        continue;
      }
      explicitRank = entry.rank as number;
    } else if (entry.index !== undefined) {
      if (!Number.isInteger(entry.index)) {
        diagnostics.push(`trends[${responseIndex}]:invalid_rank`);
        continue;
      }
      explicitRank = entry.index as number;
    }
    const group = trendGroup(explicitRank);
    const keyword = cleanString(entry.keyword, 300);
    const url = validOfficialPermalink(entry.url);
    if (!group) {
      diagnostics.push(`trends[${responseIndex}]:invalid_rank`);
      continue;
    }
    if (!keyword) {
      diagnostics.push(`trends[${responseIndex}]:invalid_keyword`);
      continue;
    }
    if (!url) {
      diagnostics.push(`trends[${responseIndex}]:invalid_url`);
      continue;
    }
    trends.push({ keyword, url, rank: explicitRank, group, capturedAt, staleAt, responseIndex });
  }
  const rows = trends
    .sort((left, right) => left.rank - right.rank || left.responseIndex - right.responseIndex)
    .map(({ responseIndex: _responseIndex, ...trend }) => trend);
  return { rows, diagnostics, inspected: inspectedEntries.length };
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

function boundedLimit(value: number | undefined, fallback: number, maximum: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${label} invalido.`);
  if (value > maximum) throw new Error(`${label} excede o limite permitido.`);
  return value;
}

export async function collectOfficialEvidence(
  input: CollectOfficialEvidenceInput
): Promise<OfficialResearchResult> {
  if ((input.siteId ?? "MLB") !== "MLB") throw new Error("Somente o site MLB e permitido nesta pesquisa.");
  if (input.categoryOverride && (!/^MLB\d+$/.test(input.categoryOverride.id) ||
    !/^[a-f0-9]{64}$/.test(input.categoryOverride.confirmationHash))) {
    throw new Error("Override humano de categoria invalido.");
  }
  const capturedAt = parsedCapturedAt(input.capturedAt);
  const staleAt = new Date(new Date(capturedAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const context: EndpointContext = {
    fetchMl: input.fetchMl,
    capturedAt,
    timeoutMs: boundedLimit(input.timeoutMs, DEFAULT_TIMEOUT_MS, HARD_MAX_TIMEOUT_MS, "Timeout"),
    maxBodyBytes: boundedLimit(input.maxBodyBytes, DEFAULT_MAX_BODY_BYTES, HARD_MAX_BODY_BYTES, "Limite de corpo"),
    lookupEvidence: input.lookupEvidence,
    beforeEndpoint: input.beforeEndpoint,
    checkpointEvidence: input.checkpointEvidence,
    replayed: new WeakSet<object>()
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
      query: { q: query.text, limit: 3 },
      queryIndex: index
    });
    const candidate = discoveryCandidate(evidence);
    if (evidence.availability === "available" && Array.isArray(evidence.rawPayload) && evidence.rawPayload.length === 0) {
      evidence = { ...evidence, availability: "empty", errorCode: null };
    } else if (evidence.availability === "available" && !candidate) {
      evidence = markEvidence(evidence, "schema_drift");
    }
    await checkpoint(context, evidence, index);
    discoveryEvidence.push(evidence);
    if (candidate) candidates.push(candidate);
  }

  const distinctCategoryIds = [...new Set(candidates.map((candidate) => candidate.id))];
  if (!input.categoryOverride && distinctCategoryIds.length !== 1) {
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

  const categoryId = input.categoryOverride?.id ?? distinctCategoryIds[0];
  let categoryEvidence = await callEndpoint(context, {
    kind: "category_detail",
    evidenceKey: `ml:category:${categoryId}`,
    path: `/categories/${categoryId}`
  });
  const categoryResult = validCategoryDetail(categoryEvidence, categoryId);
  if (categoryResult.availability === "schema_drift" || categoryResult.availability === "invalid_category") {
    categoryEvidence = markEvidence(categoryEvidence, categoryResult.availability, categoryResult.diagnostics);
  }
  await checkpoint(context, categoryEvidence);
  if (!categoryResult.category) {
    return {
      siteId: "MLB",
      category: null,
      categoryStatus: categoryResult.availability === "schema_drift" || categoryResult.availability === "invalid_category"
        ? "invalid"
        : "unavailable",
      highlights: [],
      trends: [],
      evidence: [...discoveryEvidence, categoryEvidence],
      capturedAt
    };
  }

  const [highlightResult, trendResult] = await Promise.all([
    (async () => {
      let evidence = await callEndpoint(context, {
        kind: "highlights",
        evidenceKey: `ml:highlights:${categoryId}`,
        path: `/highlights/MLB/category/${categoryId}`
      });
      const normalization = normalizeHighlights(evidence);
      if (evidence.availability === "available") {
        if (
          !isRecord(evidence.rawPayload) ||
          !Array.isArray(evidence.rawPayload.content) ||
          (normalization.inspected > 0 && normalization.rows.length === 0)
        ) {
          evidence = markEvidence(evidence, "schema_drift", normalization.diagnostics);
        } else if (normalization.diagnostics.length > 0) {
          evidence = markEvidence(evidence, "partial", normalization.diagnostics);
        } else if (normalization.inspected === 0) {
          evidence = { ...evidence, availability: "empty", errorCode: null };
        }
      }
      await checkpoint(context, evidence);
      return { evidence, normalization };
    })(),
    (async () => {
      let evidence = await callEndpoint(context, {
        kind: "trends",
        evidenceKey: `ml:trends:${categoryId}`,
        path: `/trends/MLB/${categoryId}`,
        staleAt
      });
      const normalization = normalizeTrends(evidence, capturedAt, staleAt);
      if (evidence.availability === "available") {
        if (
          !Array.isArray(evidence.rawPayload) ||
          (normalization.inspected > 0 && normalization.rows.length === 0)
        ) {
          evidence = markEvidence(evidence, "schema_drift", normalization.diagnostics);
        } else if (normalization.diagnostics.length > 0) {
          evidence = markEvidence(evidence, "partial", normalization.diagnostics);
        } else if (normalization.inspected === 0) {
          evidence = { ...evidence, availability: "empty", errorCode: null };
        }
      }
      await checkpoint(context, evidence);
      return { evidence, normalization };
    })()
  ]);
  const highlightsEvidence = highlightResult.evidence;
  const highlightNormalization = highlightResult.normalization;
  const trendsEvidence = trendResult.evidence;
  const trendNormalization = trendResult.normalization;
  const detailResults = await mapWithConcurrency(highlightNormalization.rows, DETAIL_CONCURRENCY, async (highlight) => {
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
    const normalizedDetail = normalizeProductDetail(detailEvidence, highlight.id, highlight.type);
    const finalEvidence = detailEvidence.availability === "available" && !normalizedDetail.detail
      ? markEvidence(detailEvidence, "schema_drift", normalizedDetail.diagnostics)
      : detailEvidence;
    await checkpoint(context, finalEvidence);
    return {
      highlight: {
        ...highlight,
        detail: normalizedDetail.detail,
        detailAvailability: finalEvidence.availability
      },
      evidence: finalEvidence
    };
  });
  const highlights = detailResults.map((result) => result.highlight);
  const detailsEvidence = detailResults.flatMap((result) => result.evidence ? [result.evidence] : []);
  const trends = trendNormalization.rows;

  return {
    siteId: "MLB",
    category: categoryResult.category,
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
