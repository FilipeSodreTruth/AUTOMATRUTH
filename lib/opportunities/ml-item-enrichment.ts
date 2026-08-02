const ML_ITEMS_ENDPOINT = "https://api.mercadolibre.com/items";
const ML_ITEM_ATTRIBUTES = ["id", "seller_id", "catalog_listing", "shipping"] as const;
const MAX_IDS_PER_REQUEST = 20;
const MAX_CONCURRENCY = 2;
const MAX_RESPONSE_BYTES = 262_144;
const REQUEST_TIMEOUT_MS = 5_000;

type SnapshotStatus = "available" | "partial" | "unavailable";

export type MlOfficialItemFields = {
  sellerId: string | null;
  catalogListing: boolean | null;
  fullShipping: boolean | null;
  freeShipping: boolean | null;
};

type SnapshotResult = {
  code: number;
  body: {
    id: string;
    seller_id: string | null;
    catalog_listing: boolean | null;
    shipping: {
      logistic_type: string | null;
      free_shipping: boolean | null;
    };
  };
};

type SnapshotError = {
  batchIndex: number;
  code: "timeout" | "request_failed" | "http_error" | "non_json" | "body_too_large" | "schema_drift";
  httpStatus?: number;
};

export type MlOfficialItemSnapshot = {
  schemaVersion: "ml-official-items-v1";
  endpoint: typeof ML_ITEMS_ENDPOINT;
  attributes: readonly string[];
  status: SnapshotStatus;
  requestedIds: string[];
  results: SnapshotResult[];
  missingIds: string[];
  errors: SnapshotError[];
};

export type MlOfficialItemEnrichment = {
  snapshot: MlOfficialItemSnapshot;
  fieldsById: Map<string, MlOfficialItemFields>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

async function boundedResponseJson(response: Response): Promise<{ ok: true; value: unknown } | { ok: false; code: "non_json" | "body_too_large" }> {
  const declared = response.headers.get("content-length");
  if (declared !== null && (!Number.isSafeInteger(Number(declared)) || Number(declared) > MAX_RESPONSE_BYTES)) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, code: "body_too_large" };
  }
  if (!response.body) return { ok: false, code: "non_json" };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, code: "body_too_large" };
    }
    text += decoder.decode(part.value, { stream: true });
  }
  text += decoder.decode();
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, code: "non_json" };
  }
}

function sellerId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return typeof value === "string" && /^\d{1,30}$/.test(value) ? value : null;
}

function sanitizeResult(value: unknown): SnapshotResult | null {
  if (!isRecord(value) || !Number.isInteger(value.code) || value.code !== 200 || !isRecord(value.body)) return null;
  const id = typeof value.body.id === "string" && /^MLB\d{1,20}$/.test(value.body.id) ? value.body.id : null;
  if (!id) return null;
  const shipping = isRecord(value.body.shipping) ? value.body.shipping : {};
  const logisticType = typeof shipping.logistic_type === "string" && /^[a-z0-9_]{1,80}$/.test(shipping.logistic_type)
    ? shipping.logistic_type
    : null;
  return {
    code: 200,
    body: {
      id,
      seller_id: sellerId(value.body.seller_id),
      catalog_listing: typeof value.body.catalog_listing === "boolean" ? value.body.catalog_listing : null,
      shipping: {
        logistic_type: logisticType,
        free_shipping: typeof shipping.free_shipping === "boolean" ? shipping.free_shipping : null
      }
    }
  };
}

async function fetchBatch(
  ids: string[],
  batchIndex: number,
  fetcher: typeof fetch
): Promise<{ results: SnapshotResult[]; error: SnapshotError | null }> {
  const url = new URL(ML_ITEMS_ENDPOINT);
  url.searchParams.set("ids", ids.join(","));
  url.searchParams.set("attributes", ML_ITEM_ATTRIBUTES.join(","));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetcher(url.toString(), {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { results: [], error: { batchIndex, code: "http_error", httpStatus: response.status } };
    }
    const parsed = await boundedResponseJson(response);
    if (!parsed.ok) return { results: [], error: { batchIndex, code: parsed.code } };
    if (!Array.isArray(parsed.value)) return { results: [], error: { batchIndex, code: "schema_drift" } };
    const requestedIds = new Set(ids);
    const seenIds = new Set<string>();
    const results: SnapshotResult[] = [];
    let schemaDrift = false;
    for (const value of parsed.value) {
      const result = sanitizeResult(value);
      if (!result || !requestedIds.has(result.body.id) || seenIds.has(result.body.id)) {
        schemaDrift = true;
        continue;
      }
      seenIds.add(result.body.id);
      results.push(result);
    }
    return {
      results,
      error: schemaDrift ? { batchIndex, code: "schema_drift" } : null
    };
  } catch {
    return {
      results: [],
      error: { batchIndex, code: controller.signal.aborted ? "timeout" : "request_failed" }
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchMlOfficialItemEnrichment(
  rawIds: readonly string[],
  fetcher: typeof fetch = fetch
): Promise<MlOfficialItemEnrichment> {
  const requestedIds = [...new Set(rawIds.filter((id) => /^MLB\d{1,20}$/.test(id)))];
  const batches = chunks(requestedIds, MAX_IDS_PER_REQUEST);
  const outputs: Array<Awaited<ReturnType<typeof fetchBatch>> | undefined> = new Array(batches.length);
  let nextBatch = 0;
  const worker = async () => {
    while (nextBatch < batches.length) {
      const batchIndex = nextBatch++;
      outputs[batchIndex] = await fetchBatch(batches[batchIndex], batchIndex, fetcher);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, batches.length) }, () => worker()));

  const results = outputs.flatMap((output) => output?.results ?? []);
  const errors = outputs.flatMap((output) => output?.error ? [output.error] : []);
  const fieldsById = new Map<string, MlOfficialItemFields>();
  const completeIds = new Set<string>();
  for (const result of results) {
    const body = result.body;
    const fields: MlOfficialItemFields = {
      sellerId: body.seller_id,
      catalogListing: body.catalog_listing,
      fullShipping: body.shipping.logistic_type === null ? null : body.shipping.logistic_type === "fulfillment",
      freeShipping: body.shipping.free_shipping
    };
    fieldsById.set(body.id, fields);
    if (Object.values(fields).every((value) => value !== null)) completeIds.add(body.id);
  }
  const missingIds = requestedIds.filter((id) => !completeIds.has(id));
  const status: SnapshotStatus = missingIds.length === 0 && errors.length === 0
    ? "available"
    : results.length > 0
      ? "partial"
      : "unavailable";
  return {
    fieldsById,
    snapshot: {
      schemaVersion: "ml-official-items-v1",
      endpoint: ML_ITEMS_ENDPOINT,
      attributes: [...ML_ITEM_ATTRIBUTES],
      status,
      requestedIds,
      results,
      missingIds,
      errors
    }
  };
}
