import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  collectOfficialEvidence,
  type MlEvidenceFetch,
  type OfficialEvidenceRecord,
  type OfficialResearchResult
} from "./ml-official";
import {
  persistEvidenceSnapshot,
  type EvidenceSnapshotInput
} from "./evidence-store";
import {
  buildCatalogProfile,
  ProfileValidationError,
  validateConfirmedProfile,
  type ApparelOpportunityProfile
} from "./profile";
import {
  buildPersistedOfficialSummary,
  type PersistedOfficialSummary
} from "./official-summary";
import { planResearchQueries, type PlannedQuery } from "./query-planner";
import { opportunityPrerequisiteHash } from "./prerequisite-hash";
import { verifyCategoryConfirmation } from "./category-confirmation";

const LEASE_MS = 15 * 60 * 1000;
const DEFAULT_RETRY_AFTER_SECONDS = 30;
const MAX_RETRY_AFTER_SECONDS = 300;
const TRANSIENT_AVAILABILITY = new Set([
  "rate_limited", "provider_error", "timeout"
]);
const ALLOWED_QUERY_STATES = new Set([
  "pending", "completed", "retryable", "error", "running"
]);

export type RunItemQuery = {
  id: string;
  queryText: string;
  purpose: string;
  status: string;
  attempt: number;
  startedAt: Date | null;
  completedAt: Date | null;
};

export type RunItemScopedItem = {
  id: string;
  batchId: string;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  profileJson: string | null;
  researchStatus: string | null;
  researchLeaseGeneration: number;
  researchLeaseStartedAt: Date | null;
  researchPrerequisiteHash: string | null;
  sourceCode: string | null;
  brand: string | null;
  segment: string | null;
  garmentType: string | null;
  fabricLine: string | null;
  sizesJson: string | null;
  colorsJson: string | null;
  rawRow: string | null;
  hasPhotoEvidence: boolean;
  hasProfileConfirmation: boolean;
  photoEvidenceHash: string | null;
  profileConfirmationPayload: string | null;
  profileConfirmationHash: string | null;
  categoryId: string | null;
  categoryStatus: string | null;
  categoryConfirmationHash: string | null;
  queries: RunItemQuery[];
};

export type StoredOfficialEvidence = {
  queryId: string | null;
  evidenceKey: string;
  prerequisiteHash: string | null;
  rawPayload: string | null;
  capturedAt: Date;
  staleAt: Date | null;
};

export type RunItemSnapshot = {
  item: RunItemScopedItem;
  snapshotStartedAt: Date;
  leaseToken: Date;
  leaseGeneration: number;
  prerequisiteHash: string;
  priorOfficialEvidence: StoredOfficialEvidence[];
};

type ClaimResult =
  | { state: "claimed"; snapshot: RunItemSnapshot }
  | { state: "already_running"; retryAfterSeconds: number }
  | { state: "conflict" };

export type QueryOutcome = {
  id: string;
  status: "completed" | "retryable";
  error: string | null;
};

export type FinalizeRunInput = {
  snapshot: RunItemSnapshot;
  state: "review" | "retryable";
  evidence: Array<EvidenceSnapshotInput>;
  queryOutcomes: QueryOutcome[];
  categoryId: string | null;
  categoryStatus: OfficialResearchResult["categoryStatus"];
  researchError: string | null;
  demandLevel: null;
  conclusion: null;
  publicCaptureStatus: "pending";
  officialSummary: PersistedOfficialSummary;
  completedAt: Date;
};

export type EvidenceStore = (
  tx: Prisma.TransactionClient,
  evidence: EvidenceSnapshotInput
) => Promise<string>;

export type RunItemRepository = {
  loadScopedItem(input: RunItemInput): Promise<RunItemScopedItem | null>;
  claim(input: RunItemInput & { item: RunItemScopedItem; at: Date; staleBefore: Date }): Promise<ClaimResult>;
  heartbeat(input: {
    snapshot: RunItemSnapshot;
    queryId: string | null;
    at: Date;
  }): Promise<boolean>;
  checkpoint(input: {
    snapshot: RunItemSnapshot;
    evidence: OfficialEvidenceRecord;
    queryId: string | null;
    at: Date;
  }, persist: EvidenceStore): Promise<boolean>;
  finalize(input: FinalizeRunInput, persist: EvidenceStore): Promise<boolean>;
  fail(input: {
    snapshot: RunItemSnapshot;
    at: Date;
    error: string;
  }): Promise<boolean>;
};

export type RunItemInput = {
  batchId: string;
  itemId: string;
  projectId: string;
  userId: string;
};

export type RunItemHttpResult = {
  status: number;
  body: Record<string, unknown>;
};

export type RunItemDependencies = {
  repository: RunItemRepository;
  collector: typeof collectOfficialEvidence;
  store: EvidenceStore;
  fetchMl: MlEvidenceFetch;
  now: () => Date;
  defaultRetryAfterSeconds?: number;
};

function safeError(code: string, error: string, status = 409): RunItemHttpResult {
  return { status, body: { ok: false, code, error } };
}

function exactQueryPlan(item: RunItemScopedItem, profile: ApparelOpportunityProfile): boolean {
  if (item.queries.length < 3 || item.queries.length > 5) return false;
  if (item.queries.some((query) => !ALLOWED_QUERY_STATES.has(query.status))) return false;
  const planned = planResearchQueries(profile);
  if (planned.length !== item.queries.length) return false;
  return item.queries.every((query, index) =>
    query.queryText === planned[index].text && query.purpose === planned[index].purpose
  );
}

function validatePrerequisites(item: RunItemScopedItem):
  | { profile: ApparelOpportunityProfile }
  | { result: RunItemHttpResult } {
  if (item.photoStatus !== "confirmed" || !item.hasPhotoEvidence) {
    return { result: safeError("photo_not_confirmed", "Confirme o recorte e sua evidencia antes de pesquisar.") };
  }
  if (!item.currentPhotoEvidenceHash || item.currentPhotoEvidenceHash !== item.photoEvidenceHash) {
    return { result: safeError("photo_not_confirmed", "Reconforme o recorte fotografico atual antes de pesquisar.") };
  }
  if (!item.profileJson || !item.hasProfileConfirmation) {
    return { result: safeError("profile_not_confirmed", "Confirme o perfil do produto antes de pesquisar.") };
  }
  let rawProfile: unknown;
  try {
    rawProfile = JSON.parse(item.profileJson);
  } catch {
    return { result: safeError("profile_invalid", "O perfil confirmado e invalido; confirme-o novamente.") };
  }
  let confirmation: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(item.profileConfirmationPayload ?? "null");
    confirmation = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    confirmation = null;
  }
  if (!confirmation || JSON.stringify(confirmation.profile) !== JSON.stringify(rawProfile)) {
    return { result: safeError("profile_not_confirmed", "Confirme novamente o perfil para a evidencia fotografica atual.") };
  }
  let profile: ApparelOpportunityProfile;
  try {
    profile = validateConfirmedProfile(buildCatalogProfile(item), rawProfile);
  } catch (error) {
    const message = error instanceof ProfileValidationError
      ? "O perfil confirmado nao atende aos pre-requisitos; confirme-o novamente."
      : "O perfil confirmado e invalido; confirme-o novamente.";
    return { result: safeError("profile_invalid", message) };
  }
  if (!profile.garmentType || !profile.audience || !exactQueryPlan(item, profile)) {
    return { result: safeError("queries_not_ready", "Confirme um perfil com 3 a 5 consultas validas antes de pesquisar.") };
  }
  const confirmedQueries = confirmation.queries;
  const currentQueries = item.queries.map((query) => ({ text: query.queryText, purpose: query.purpose }));
  const usesPhoto = profile.features.some((feature) => feature.source === "photo_observation");
  if (
    JSON.stringify(confirmedQueries) !== JSON.stringify(currentQueries) ||
    (usesPhoto && confirmation.photoEvidenceHash !== item.photoEvidenceHash)
  ) {
    return { result: safeError("profile_not_confirmed", "Confirme novamente o perfil para a evidencia fotografica atual.") };
  }
  return { profile };
}

function parseStoredEvidence(value: StoredOfficialEvidence): OfficialEvidenceRecord | null {
  if (!value.rawPayload) return null;
  try {
    const parsed: unknown = JSON.parse(value.rawPayload);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Partial<OfficialEvidenceRecord>;
    if (
      typeof record.evidenceKey !== "string" || typeof record.url !== "string" ||
      typeof record.sourceEndpoint !== "string" || typeof record.availability !== "string" ||
      !Array.isArray(record.diagnostics)
    ) return null;
    return record as OfficialEvidenceRecord;
  } catch {
    return null;
  }
}

function requestUrl(path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  const url = new URL(path, "https://api.mercadolibre.com");
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function retryHint(body: unknown): number | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const value = record.retry_after ?? record.retryAfterSeconds;
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(parsed) || (parsed as number) <= 0) return null;
  return Math.min(MAX_RETRY_AFTER_SECONDS, parsed as number);
}

function evidenceQueryId(evidence: OfficialEvidenceRecord, queries: RunItemQuery[]): string | null {
  if (evidence.kind !== "category_discovery") return null;
  const match = /^ml:category-discovery:(\d+)$/.exec(evidence.evidenceKey);
  const index = match ? Number(match[1]) : -1;
  return queries[index]?.id ?? null;
}

function isTransientEvidence(evidence: OfficialEvidenceRecord): boolean {
  return TRANSIENT_AVAILABILITY.has(evidence.availability) ||
    (evidence.availability === "unavailable" && (
      evidence.httpStatus === null || evidence.httpStatus === 0 || evidence.httpStatus === 408
    ));
}

function discoveryOutcomes(result: OfficialResearchResult, queries: RunItemQuery[]): QueryOutcome[] {
  const byQuery = new Map<string, OfficialEvidenceRecord>();
  for (const evidence of result.evidence) {
    const queryId = evidenceQueryId(evidence, queries);
    if (queryId) byQuery.set(queryId, evidence);
  }
  return queries.map((query) => {
    if (query.status === "completed") return { id: query.id, status: "completed" as const, error: null };
    const evidence = byQuery.get(query.id);
    const transient = !evidence || isTransientEvidence(evidence);
    return {
      id: query.id,
      status: transient ? "retryable" as const : "completed" as const,
      error: transient ? "provider_retryable" : null
    };
  });
}

function evidenceInputs(
  result: OfficialResearchResult,
  snapshot: RunItemSnapshot
): EvidenceSnapshotInput[] {
  return result.evidence.map((evidence) => ({
    batchId: snapshot.item.batchId,
    itemId: snapshot.item.id,
    queryId: evidenceQueryId(evidence, snapshot.item.queries),
    prerequisiteHash: snapshot.prerequisiteHash,
    source: "ml_official",
    evidenceKey: evidence.evidenceKey,
    url: evidence.url,
    rawPayload: evidence,
    capturedAt: evidence.capturedAt,
    staleAt: evidence.staleAt
  }));
}

function hasTransientEvidence(result: OfficialResearchResult): boolean {
  return result.evidence.some(isTransientEvidence);
}

export async function runItemStudy(
  input: RunItemInput,
  dependencies: RunItemDependencies
): Promise<RunItemHttpResult> {
  const item = await dependencies.repository.loadScopedItem(input);
  if (!item) return safeError("item_not_found", "Item nao encontrado neste estudo.", 404);
  const prerequisite = validatePrerequisites(item);
  if ("result" in prerequisite) return prerequisite.result;
  if (item.researchStatus === "review" || item.researchStatus === "completed") {
    if (item.researchPrerequisiteHash !== prerequisiteHash(item)) {
      return safeError("prerequisite_changed", "Os pre-requisitos mudaram; confirme o perfil antes de pesquisar.");
    }
    return {
      status: 200,
      body: { ok: true, state: item.researchStatus, idempotent: true, publicCaptureStatus: "pending" }
    };
  }
  const claimedAt = dependencies.now();
  const claim = await dependencies.repository.claim({
    ...input,
    item,
    at: claimedAt,
    staleBefore: new Date(claimedAt.getTime() - LEASE_MS)
  });
  if (claim.state === "already_running") {
    return {
      status: 409,
      body: {
        ok: false,
        code: "already_running",
        error: "A pesquisa deste item ja esta em andamento.",
        retryAfterSeconds: claim.retryAfterSeconds
      }
    };
  }
  if (claim.state === "conflict") {
    return safeError("retry_state_changed", "O estado do item mudou; recarregue antes de tentar novamente.");
  }

  const snapshot = claim.snapshot;
  const cached = new Map<string, OfficialEvidenceRecord>();
  const cacheKey = (queryId: string | null, evidenceKey: string, url: string) =>
    `${queryId ?? "shared"}\0${evidenceKey}\0${url}`;
  for (const stored of snapshot.priorOfficialEvidence.sort((left, right) =>
    right.capturedAt.getTime() - left.capturedAt.getTime()
  )) {
    const evidence = parseStoredEvidence(stored);
    if (
      evidence && stored.prerequisiteHash === snapshot.prerequisiteHash &&
      (stored.staleAt === null || stored.staleAt > snapshot.leaseToken) &&
      stored.evidenceKey === evidence.evidenceKey &&
      !isTransientEvidence(evidence)
    ) {
      const key = cacheKey(stored.queryId, evidence.evidenceKey, evidence.url);
      if (!cached.has(key)) cached.set(key, evidence);
    }
  }

  let providerRetryAfter: number | null = null;
  let leaseOperationQueue = Promise.resolve();
  const enqueueLeaseOperation = <T>(operation: () => Promise<T>) => {
    const queued = leaseOperationQueue.then(operation);
    leaseOperationQueue = queued.then(() => undefined, () => undefined);
    return queued;
  };
  const heartbeat = (queryId: string | null) => {
    return enqueueLeaseOperation(async () => {
      const at = dependencies.now();
      const renewed = await dependencies.repository.heartbeat({ snapshot, queryId, at });
      if (!renewed) throw new Error("lease_lost");
      snapshot.leaseToken = at;
    });
  };
  const trackedFetch: MlEvidenceFetch = async (path, options) => {
    const response = await dependencies.fetchMl(path, options);
    if (response.status === 429) providerRetryAfter = retryHint(response.body) ?? providerRetryAfter;
    return response;
  };

  try {
    const result = await dependencies.collector({
      profile: prerequisite.profile,
      queries: snapshot.item.queries.map((query) => ({
        text: query.queryText,
        purpose: query.purpose as PlannedQuery["purpose"]
      })),
      fetchMl: trackedFetch,
      capturedAt: snapshot.snapshotStartedAt,
      ...(snapshot.item.categoryId && snapshot.item.categoryConfirmationHash ? {
        categoryOverride: {
          id: snapshot.item.categoryId,
          confirmationHash: snapshot.item.categoryConfirmationHash
        }
      } : {}),
      lookupEvidence: async (identity) => {
        const queryId = identity.queryIndex === null
          ? null
          : snapshot.item.queries[identity.queryIndex]?.id ?? null;
        return cached.get(cacheKey(queryId, identity.evidenceKey, identity.url)) ?? null;
      },
      beforeEndpoint: async (identity) => {
        const queryId = identity.queryIndex === null
          ? null
          : snapshot.item.queries[identity.queryIndex]?.id ?? null;
        await heartbeat(queryId);
      },
      checkpointEvidence: async (evidence, identity) => {
        const queryId = identity.queryIndex === null
          ? null
          : snapshot.item.queries[identity.queryIndex]?.id ?? null;
        await enqueueLeaseOperation(async () => {
          const saved = await dependencies.repository.checkpoint({
            snapshot, evidence, queryId, at: dependencies.now()
          }, dependencies.store);
          if (!saved) throw new Error("lease_lost");
        });
      }
    });
    await leaseOperationQueue;
    const retryable = hasTransientEvidence(result);
    const completedAt = dependencies.now();
    const finalized = await dependencies.repository.finalize({
      snapshot,
      state: retryable ? "retryable" : "review",
      evidence: evidenceInputs(result, snapshot),
      queryOutcomes: discoveryOutcomes(result, snapshot.item.queries),
      categoryId: result.category?.id ?? null,
      categoryStatus: result.categoryStatus,
      researchError: retryable
        ? "provider_retryable"
        : result.categoryStatus === "confirmed" ? null : `official_inconclusive:${result.categoryStatus}`,
      demandLevel: null,
      conclusion: null,
      publicCaptureStatus: "pending",
      officialSummary: buildPersistedOfficialSummary(result, snapshot.prerequisiteHash),
      completedAt
    }, dependencies.store);
    if (!finalized) return safeError("retry_state_changed", "A lease da pesquisa expirou; tente novamente.");
    if (retryable) {
      const fallback = dependencies.defaultRetryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
      return {
        status: 429,
        body: {
          ok: false,
          code: "provider_retryable",
          error: "O Mercado Livre limitou ou interrompeu a coleta; o progresso foi salvo.",
          retryAfterSeconds: providerRetryAfter ?? Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, fallback)),
          partialEvidenceCount: result.evidence.length
        }
      };
    }
    return {
      status: 200,
      body: {
        ok: true,
        state: "review",
        categoryStatus: result.categoryStatus,
        evidenceCount: result.evidence.length,
        publicCaptureStatus: "pending"
      }
    };
  } catch (error) {
    const errorCode = error instanceof Error && error.message === "lease_lost"
      ? "lease_lost"
      : "collector_retryable";
    await dependencies.repository.fail({ snapshot, at: dependencies.now(), error: errorCode }).catch(() => false);
    return {
      status: errorCode === "lease_lost" ? 409 : 429,
      body: {
        ok: false,
        code: errorCode,
        error: errorCode === "lease_lost"
          ? "A lease da pesquisa expirou; tente novamente."
          : "A coleta oficial foi interrompida; tente novamente.",
        ...(errorCode === "collector_retryable" ? { retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS } : {})
      }
    };
  }
}

function mapScopedItem(record: {
  id: string;
  batchId: string;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  profileJson: string | null;
  researchStatus: string | null;
  researchLeaseGeneration: number;
  researchLeaseStartedAt: Date | null;
  researchPrerequisiteHash: string | null;
  sourceCode: string | null;
  brand: string | null;
  segment: string | null;
  garmentType: string | null;
  fabricLine: string | null;
  sizesJson: string | null;
  colorsJson: string | null;
  rawRow: string | null;
  categoryId: string | null;
  categoryStatus: string | null;
  researchQueries: RunItemQuery[];
  evidences: Array<{ source: string; evidenceKey: string; contentHash: string; rawPayload: string | null; staleAt: Date | null }>;
}): RunItemScopedItem {
  const photoEvidence = record.evidences.find((entry) =>
    entry.source === "catalog" && entry.evidenceKey === `catalog-photo:${record.id}` &&
    entry.contentHash === record.currentPhotoEvidenceHash
  );
  const profileConfirmation = record.evidences.find((entry) =>
    entry.evidenceKey === `profile-confirmation:${record.id}`
  );
  const categoryConfirmation = verifyCategoryConfirmation({
    itemId: record.id,
    categoryId: record.categoryId,
    categoryStatus: record.categoryStatus,
    evidences: record.evidences
  });
  return {
    ...record,
    hasPhotoEvidence: Boolean(photoEvidence),
    hasProfileConfirmation: Boolean(profileConfirmation),
    photoEvidenceHash: photoEvidence?.contentHash ?? null,
    profileConfirmationPayload: profileConfirmation?.rawPayload ?? null,
    profileConfirmationHash: profileConfirmation?.contentHash ?? null,
    categoryConfirmationHash: categoryConfirmation?.confirmationHash ?? null,
    queries: record.researchQueries
  };
}

function prerequisiteHash(item: RunItemScopedItem): string {
  return opportunityPrerequisiteHash({
    currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
    profileConfirmationHash: item.profileConfirmationHash,
    categoryConfirmationHash: item.categoryConfirmationHash,
    queries: item.queries
  });
}

function samePersistedQueries(current: RunItemQuery[], expected: RunItemQuery[]): boolean {
  return current.length === expected.length && current.every((query, index) => {
    const candidate = expected[index];
    return Boolean(candidate) &&
      query.id === candidate.id &&
      query.queryText === candidate.queryText &&
      query.purpose === candidate.purpose &&
      query.status === candidate.status &&
      query.attempt === candidate.attempt &&
      query.startedAt?.getTime() === candidate.startedAt?.getTime() &&
      query.completedAt?.getTime() === candidate.completedAt?.getTime();
  });
}

const scopedSelect = {
  id: true,
  batchId: true,
  photoStatus: true,
  currentPhotoEvidenceHash: true,
  profileJson: true,
  researchStatus: true,
  researchLeaseGeneration: true,
  researchLeaseStartedAt: true,
  researchPrerequisiteHash: true,
  sourceCode: true,
  brand: true,
  segment: true,
  garmentType: true,
  fabricLine: true,
  sizesJson: true,
  colorsJson: true,
  rawRow: true,
  categoryId: true,
  categoryStatus: true,
  researchQueries: {
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true, queryText: true, purpose: true, status: true, attempt: true,
      startedAt: true, completedAt: true
    }
  },
  evidences: {
    where: {
      staleAt: null,
      OR: [
        { source: "catalog" },
        { evidenceKey: { startsWith: "profile-confirmation:" } },
        { evidenceKey: { startsWith: "category-confirmation:" } },
        { evidenceKey: { startsWith: "category-correction:" } },
        { source: "ml_official_category_validation" },
        { source: "ml_official", evidenceKey: { startsWith: "ml:category:" } }
      ]
    },
    orderBy: [{ capturedAt: "desc" as const }, { id: "desc" as const }],
    select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true, staleAt: true }
  }
};

export function createPrismaRunItemRepository(database: typeof prisma): RunItemRepository {
  return {
  async loadScopedItem(input) {
    const item = await database.sourcingItem.findFirst({
      where: {
        id: input.itemId,
        batchId: input.batchId,
        batch: {
          projectId: input.projectId,
          userId: input.userId,
          studyType: "catalog_opportunity"
        }
      },
      select: scopedSelect
    });
    return item ? mapScopedItem(item) : null;
  },

  async claim(input) {
    class PrerequisiteChanged extends Error {}
    try {
      return await database.$transaction(async (tx) => {
        const claimed = await tx.sourcingItem.updateMany({
        where: {
          id: input.itemId,
          batchId: input.batchId,
          photoStatus: "confirmed",
          profileJson: input.item.profileJson,
          batch: {
            projectId: input.projectId,
            userId: input.userId,
            studyType: "catalog_opportunity",
            status: { not: "completed" }
          },
          OR: [
            { researchStatus: null },
            { researchStatus: { in: ["pending", "error", "retryable"] } },
            {
              researchStatus: "running",
              OR: [
                { researchLeaseStartedAt: null },
                { researchLeaseStartedAt: { lte: input.staleBefore } }
              ]
            }
          ]
        },
        data: {
          researchStatus: "running",
          researchError: null,
          researchLeaseGeneration: { increment: 1 },
          researchLeaseStartedAt: input.at,
          researchPrerequisiteHash: null
        }
      });
      if (claimed.count !== 1) {
        const current = await tx.sourcingItem.findUnique({
          where: { id: input.itemId },
          select: { researchStatus: true, researchLeaseStartedAt: true }
        });
        if (current?.researchStatus === "running") {
          const leaseAt = current.researchLeaseStartedAt?.getTime() ?? input.at.getTime();
          const seconds = Math.max(1, Math.ceil((leaseAt + LEASE_MS - input.at.getTime()) / 1000));
          return { state: "already_running" as const, retryAfterSeconds: seconds };
        }
        return { state: "conflict" as const };
      }
      const currentRecord = await tx.sourcingItem.findUnique({
        where: { id: input.itemId }, select: scopedSelect
      });
      if (!currentRecord) throw new PrerequisiteChanged();
      const current = mapScopedItem(currentRecord);
      if ("result" in validatePrerequisites(current)) throw new PrerequisiteChanged();
      const hash = prerequisiteHash(current);
      const fenced = await tx.sourcingItem.updateMany({
        where: {
          id: input.itemId,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: current.researchLeaseGeneration,
          researchLeaseStartedAt: input.at
        },
        data: { researchPrerequisiteHash: hash }
      });
      if (fenced.count !== 1) throw new PrerequisiteChanged();
      await tx.sourcingBatch.updateMany({
        where: { id: input.batchId, status: { not: "completed" }, snapshotStartedAt: null },
        data: { snapshotStartedAt: input.at }
      });
      const activatedBatch = await tx.sourcingBatch.updateMany({
        where: { id: input.batchId, status: { not: "completed" } },
        data: { status: "analyzing", snapshotCompletedAt: null }
      });
      if (activatedBatch.count !== 1) throw new PrerequisiteChanged();
      const batch = await tx.sourcingBatch.findUnique({
        where: { id: input.batchId }, select: { snapshotStartedAt: true }
      });
      const priorOfficialEvidence = await tx.sourcingEvidence.findMany({
        where: {
          batchId: input.batchId,
          itemId: input.itemId,
          source: "ml_official",
          prerequisiteHash: hash,
          OR: [{ staleAt: null }, { staleAt: { gt: input.at } }]
        },
        orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
        select: {
          queryId: true,
          evidenceKey: true,
          prerequisiteHash: true,
          rawPayload: true,
          capturedAt: true,
          staleAt: true
        }
      });
      return {
        state: "claimed" as const,
        snapshot: {
          item: current,
          snapshotStartedAt: batch?.snapshotStartedAt ?? input.at,
          leaseToken: input.at,
          leaseGeneration: current.researchLeaseGeneration,
          prerequisiteHash: hash,
          priorOfficialEvidence
        }
      };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof PrerequisiteChanged) return { state: "conflict" as const };
      throw error;
    }
  },

  async heartbeat(input) {
    return database.$transaction(async (tx) => {
      const renewed = await tx.sourcingItem.updateMany({
        where: {
          id: input.snapshot.item.id,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: input.snapshot.leaseGeneration,
          researchLeaseStartedAt: input.snapshot.leaseToken,
          researchPrerequisiteHash: input.snapshot.prerequisiteHash
        },
        data: { researchLeaseStartedAt: input.at }
      });
      if (renewed.count !== 1) return false;
      if (input.queryId) {
        await tx.sourcingResearchQuery.updateMany({
          where: { id: input.queryId, itemId: input.snapshot.item.id, status: { not: "completed" } },
          data: {
            status: "running",
            attempt: { increment: 1 },
            error: null,
            startedAt: input.at,
            completedAt: null
          }
        });
      }
      return true;
    }, { isolationLevel: "Serializable" });
  },

  async checkpoint(input, persist) {
    return database.$transaction(async (tx) => {
      const fenced = await tx.sourcingItem.updateMany({
        where: {
          id: input.snapshot.item.id,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: input.snapshot.leaseGeneration,
          researchLeaseStartedAt: input.snapshot.leaseToken,
          researchPrerequisiteHash: input.snapshot.prerequisiteHash
        },
        data: { researchStatus: "running" }
      });
      if (fenced.count !== 1) return false;
      await persist(tx, {
        batchId: input.snapshot.item.batchId,
        itemId: input.snapshot.item.id,
        queryId: input.queryId,
        prerequisiteHash: input.snapshot.prerequisiteHash,
        source: "ml_official",
        evidenceKey: input.evidence.evidenceKey,
        url: input.evidence.url,
        rawPayload: input.evidence,
        capturedAt: input.evidence.capturedAt,
        staleAt: input.evidence.staleAt
      });
      if (input.queryId) {
        const retryable = isTransientEvidence(input.evidence);
        await tx.sourcingResearchQuery.updateMany({
          where: { id: input.queryId, itemId: input.snapshot.item.id, status: { not: "completed" } },
          data: {
            status: retryable ? "retryable" : "completed",
            error: retryable ? "provider_retryable" : null,
            completedAt: retryable ? null : input.at
          }
        });
      }
      return true;
    }, { isolationLevel: "Serializable" });
  },

  async finalize(input, persist) {
    return database.$transaction(async (tx) => {
      const fenced = await tx.sourcingItem.updateMany({
        where: {
          id: input.snapshot.item.id,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: input.snapshot.leaseGeneration,
          researchLeaseStartedAt: input.snapshot.leaseToken,
          researchPrerequisiteHash: input.snapshot.prerequisiteHash
        },
        data: { researchStatus: "running" }
      });
      if (fenced.count !== 1) return false;
      for (const evidence of input.evidence) await persist(tx, evidence);
      for (const outcome of input.queryOutcomes) {
        await tx.sourcingResearchQuery.updateMany({
          where: { id: outcome.id, itemId: input.snapshot.item.id, status: { not: "completed" } },
          data: {
            status: outcome.status,
            error: outcome.error,
            completedAt: outcome.status === "completed" ? input.completedAt : null
          }
        });
      }
      const analysis = JSON.stringify({
        official: {
          categoryStatus: input.categoryStatus,
          ...input.officialSummary
        },
        publicCaptureStatus: input.publicCaptureStatus,
        recommendationStatus: "not_evaluated"
      });
      const updated = await tx.sourcingItem.updateMany({
        where: {
          id: input.snapshot.item.id,
          batchId: input.snapshot.item.batchId,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: input.snapshot.leaseGeneration,
          researchLeaseStartedAt: input.snapshot.leaseToken,
          researchPrerequisiteHash: input.snapshot.prerequisiteHash
        },
        data: {
          researchStatus: input.state,
          researchError: input.researchError,
          categoryId: input.categoryId,
          categoryStatus: input.categoryStatus,
          demandLevel: input.demandLevel,
          conclusion: input.conclusion,
          analysis,
          analyzedAt: input.completedAt
        }
      });
      if (updated.count !== 1) return false;
      if (input.state === "retryable") {
        await tx.sourcingBatch.update({ where: { id: input.snapshot.item.batchId }, data: { status: "partial" } });
        return true;
      }
      const unfinished = await tx.sourcingItem.count({
        where: {
          batchId: input.snapshot.item.batchId,
          OR: [
            { researchStatus: null },
            { researchStatus: { notIn: ["review", "completed"] } }
          ]
        }
      });
      if (unfinished === 0) {
        await tx.sourcingBatch.updateMany({
          where: { id: input.snapshot.item.batchId, snapshotCompletedAt: null },
          data: { status: "review", snapshotCompletedAt: input.completedAt }
        });
      } else {
        const failures = await tx.sourcingItem.count({
          where: { batchId: input.snapshot.item.batchId, researchStatus: { in: ["retryable", "error"] } }
        });
        await tx.sourcingBatch.update({
          where: { id: input.snapshot.item.batchId },
          data: { status: failures > 0 ? "partial" : "analyzing" }
        });
      }
      return true;
    }, { isolationLevel: "Serializable" });
  },

  async fail(input) {
    return database.$transaction(async (tx) => {
      const fenced = await tx.sourcingItem.updateMany({
        where: {
          id: input.snapshot.item.id,
          batch: { status: { not: "completed" } },
          researchStatus: "running",
          researchLeaseGeneration: input.snapshot.leaseGeneration,
          researchLeaseStartedAt: input.snapshot.leaseToken,
          researchPrerequisiteHash: input.snapshot.prerequisiteHash
        },
        data: { researchStatus: "running" }
      });
      if (fenced.count !== 1) return false;
      await tx.sourcingResearchQuery.updateMany({
        where: { itemId: input.snapshot.item.id, status: "running" },
        data: { status: "retryable", error: input.error }
      });
      await tx.sourcingItem.update({
        where: { id: input.snapshot.item.id },
        data: { researchStatus: "retryable", researchError: input.error }
      });
      await tx.sourcingBatch.update({
        where: { id: input.snapshot.item.batchId }, data: { status: "partial" }
      });
      return true;
    }, { isolationLevel: "Serializable" });
  }
  };
}

export const prismaRunItemRepository = createPrismaRunItemRepository(prisma);

export const defaultRunItemDependencies: RunItemDependencies = {
  repository: prismaRunItemRepository,
  collector: collectOfficialEvidence,
  store: (tx, evidence) => persistEvidenceSnapshot(tx as never, evidence),
  fetchMl: async (path, options) => {
    const { meliFetch } = await import("@/lib/meli-client");
    try {
      return await meliFetch(path, {
        query: options.query,
        auth: options.auth,
        signal: options.signal,
        maxResponseBytes: options.maxResponseBytes
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/Mercado Livre nao conectado|OAuth Mercado Livre falhou/.test(message)) {
        return { ok: false, status: 401, body: { error: "unauthorized" } };
      }
      throw error;
    }
  },
  now: () => new Date()
};
