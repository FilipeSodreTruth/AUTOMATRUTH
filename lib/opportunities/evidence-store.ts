import { createHash } from "node:crypto";
import {
  assertNoSensitiveFields,
  isForbiddenSalesField,
  isSensitiveCredentialField,
  normalizeEvidenceFieldKey
} from "./evidence-safety";

const MAX_PAYLOAD_BYTES = 512 * 1024;
const EVIDENCE_KEY = /^ml:[a-z0-9][a-z0-9:_-]{0,159}$/i;
const ALLOWED_PATHS = [
  /^\/sites\/MLB\/domain_discovery\/search$/,
  /^\/categories\/MLB\d+$/,
  /^\/highlights\/MLB\/category\/MLB\d+$/,
  /^\/trends\/MLB\/MLB\d+$/,
  /^\/products\/MLB[A-Z0-9_-]+$/,
  /^\/user-products\/MLBU[A-Z0-9_-]+$/
];

export type EvidenceSnapshotInput = {
  batchId: string;
  itemId?: string | null;
  queryId?: string | null;
  prerequisiteHash: string;
  source: "ml_official";
  evidenceKey: string;
  url?: string | null;
  rawPayload: unknown;
  capturedAt: string | Date;
  staleAt?: string | Date | null;
};

type EvidenceTransaction = {
  sourcingEvidence: {
    upsert(args: {
      where: {
        batchId_evidenceKey_contentHash: {
          batchId: string;
          evidenceKey: string;
          contentHash: string;
        };
      };
      create: Record<string, unknown>;
      update: Record<string, never>;
      select: { id: true };
    }): Promise<{ id: string }>;
  };
};

function canonicalValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Payload de evidencia contem numero invalido.");
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value !== "object") throw new Error("Payload de evidencia nao e JSON valido.");
  if (seen.has(value)) throw new Error("Payload de evidencia circular.");
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => canonicalValue(entry, seen));
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("Payload de evidencia contem objeto invalido.");
  }
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    if (isForbiddenSalesField(key)) {
      throw new Error("Payload de evidencia contem metrica de venda proibida.");
    }
    output[key] = canonicalValue((value as Record<string, unknown>)[key], seen);
  }
  return output;
}

function stableSerialize(value: unknown): string {
  const serialized = JSON.stringify(canonicalValue(value));
  if (Buffer.byteLength(serialized, "utf8") > MAX_PAYLOAD_BYTES) {
    throw new Error("Payload de evidencia excede o limite permitido.");
  }
  return serialized;
}

function requiredId(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,191}$/.test(value)) {
    throw new Error(`${label} invalido.`);
  }
  return value;
}

function optionalId(value: unknown, label: string): string | null {
  return value === null || value === undefined ? null : requiredId(value, label);
}

function requiredHash(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) {
    throw new Error(`${label} invalido.`);
  }
  return value;
}

function validDate(value: string | Date, label: string): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(`${label} invalida.`);
  return date;
}

function officialApiUrl(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("URL de evidencia invalida.");
  }
  const hasSensitiveQuery = [...url.searchParams.keys()].some((key) =>
    isSensitiveCredentialField(key, url.searchParams.get(key)) ||
    /(?:token|secret|password|authorization|api_key)/.test(normalizeEvidenceFieldKey(key))
  );
  const allowedPath = ALLOWED_PATHS.some((pattern) => pattern.test(url.pathname));
  if (url.protocol !== "https:") throw new Error("URL de evidencia invalida.");
  if (url.hostname !== "api.mercadolibre.com") throw new Error("URL de evidencia invalida.");
  if (url.username !== "" || url.password !== "" || url.hash !== "") {
    throw new Error("URL de evidencia invalida.");
  }
  if (hasSensitiveQuery || !allowedPath) throw new Error("URL de evidencia invalida.");
  return url.toString();
}

export async function persistEvidenceSnapshot(
  tx: EvidenceTransaction,
  evidence: EvidenceSnapshotInput
): Promise<string> {
  if (evidence.source !== "ml_official") throw new Error("Fonte de evidencia invalida.");
  assertNoSensitiveFields(evidence.rawPayload);
  const batchId = requiredId(evidence.batchId, "Batch");
  const itemId = optionalId(evidence.itemId, "Item");
  const queryId = optionalId(evidence.queryId, "Query");
  const prerequisiteHash = requiredHash(evidence.prerequisiteHash, "Hash de pre-requisito");
  if (!EVIDENCE_KEY.test(evidence.evidenceKey)) throw new Error("Chave de evidencia invalida.");
  const url = officialApiUrl(evidence.url);
  const rawPayload = stableSerialize(evidence.rawPayload);
  const capturedAt = validDate(evidence.capturedAt, "Data de captura");
  const staleAt = evidence.staleAt === null || evidence.staleAt === undefined
    ? null
    : validDate(evidence.staleAt, "Data de expiracao");
  if (staleAt && staleAt < capturedAt) throw new Error("Data de expiracao invalida.");
  const contentIdentity = stableSerialize({
    source: evidence.source,
    evidenceKey: evidence.evidenceKey,
    itemId,
    queryId,
    prerequisiteHash,
    url,
    rawPayload: canonicalValue(evidence.rawPayload)
  });
  const contentHash = createHash("sha256").update(contentIdentity).digest("hex");
  const saved = await tx.sourcingEvidence.upsert({
    where: {
      batchId_evidenceKey_contentHash: {
        batchId,
        evidenceKey: evidence.evidenceKey,
        contentHash
      }
    },
    create: {
      batchId,
      itemId,
      queryId,
      source: evidence.source,
      evidenceKey: evidence.evidenceKey,
      url,
      rawPayload,
      contentHash,
      prerequisiteHash,
      capturedAt,
      staleAt
    },
    update: {},
    select: { id: true }
  });
  return saved.id;
}
