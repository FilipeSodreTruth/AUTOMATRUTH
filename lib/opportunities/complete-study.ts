import { prisma } from "@/lib/prisma";
import {
  classifyComparableSignal,
  type ComparableReasonCode
} from "./comparables";
import {
  evaluateOpportunity,
  type DemandHighlight,
  type DemandMatch,
  type DemandTrend,
  type OpportunityDecision,
  type OpportunityEvaluationInput
} from "./decision";
import type {
  PersistedOfficialHighlight,
  PersistedOfficialSourceStatus,
  PersistedOfficialSummary,
  PersistedOfficialTrend
} from "./official-summary";
import {
  buildCatalogProfile,
  validateConfirmedProfile,
  type ApparelOpportunityProfile
} from "./profile";
import { opportunityPrerequisiteHash } from "./prerequisite-hash";
import { planResearchQueries } from "./query-planner";

type CompletionQuery = {
  id: string;
  queryText: string;
  purpose: string;
  status: string;
};

type CompletionEvidence = {
  source: string;
  evidenceKey: string;
  contentHash: string;
  rawPayload: string | null;
  staleAt: Date | null;
};

type CompletionComparable = {
  id: string;
  queryId: string | null;
  price: number | null;
  sellerId: string | null;
  sponsored: boolean | null;
  catalogListing: boolean | null;
  fullShipping: boolean | null;
  freeShipping: boolean | null;
  included: boolean | null;
  reviewedAt: Date | null;
  reviewedByEmail: string | null;
  queryLinks?: Array<{ queryId: string }>;
};

export type CompletionItemRecord = {
  id: string;
  batchId: string;
  createdAt: Date;
  inputName: string;
  sourceCode: string | null;
  brand: string | null;
  segment: string | null;
  garmentType: string | null;
  fabricLine: string | null;
  sizesJson: string | null;
  colorsJson: string | null;
  rawRow: string | null;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  profileJson: string | null;
  categoryId: string | null;
  categoryStatus: string | null;
  researchStatus: string | null;
  researchPrerequisiteHash: string | null;
  analysis: string | null;
  researchQueries: CompletionQuery[];
  evidences: CompletionEvidence[];
  comparables: CompletionComparable[];
};

type CompletionBatchRecord = {
  id: string;
  projectId: string | null;
  userId: string | null;
  studyType: string;
  name: string;
  status: string;
  targetCount: number;
  sampleManifest: string | null;
  snapshotCompletedAt: Date | null;
  updatedAt: Date;
  createdAt: Date;
  items: CompletionItemRecord[];
};

type CompletionFailureCode =
  | "study_not_found"
  | "study_not_ready"
  | "sample_invalid"
  | "prerequisite_incomplete"
  | "comparables_pending"
  | "official_summary_invalid"
  | "concurrent_change";

export type CompleteOpportunityStudyResult =
  | { ok: true; status: "completed"; idempotent: boolean; updatedItems: number }
  | { ok: false; code: CompletionFailureCode; error: string; issues: string[] };

type DerivedDecisionResult =
  | { ok: true; decision: OpportunityDecision }
  | { ok: false; code: Exclude<CompletionFailureCode, "study_not_found" | "study_not_ready" | "sample_invalid" | "concurrent_change">; issue: string };

const SOURCE_STATUSES = new Set<PersistedOfficialSourceStatus>(["available", "partial", "unavailable"]);
const CATEGORY_STATUSES = new Set(["confirmed", "ambiguous", "unavailable", "invalid"]);
const HIGHLIGHT_TYPES = new Set(["ITEM", "PRODUCT", "USER_PRODUCT"]);
const TREND_GROUPS = new Set(["growing", "desired", "popular"]);
const DETAIL_AVAILABILITIES = new Set([
  "available", "partial", "empty", "unauthorized", "forbidden", "not_found", "rate_limited",
  "provider_error", "unavailable", "timeout", "non_json", "body_too_large", "schema_drift",
  "invalid_category", "not_requested"
]);
const RELATED_REASONS = new Set<ComparableReasonCode>([
  "ambiguous_audience",
  "ambiguous_plus_size",
  "ambiguous_fabric",
  "ambiguous_differentiator"
]);

class CompletionConflict extends Error {}

function failure(code: CompletionFailureCode, error: string, issues: string[] = []): CompleteOpportunityStudyResult {
  return { ok: false, code, error, issues };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function boundedNullableText(value: unknown, maximum: number): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0 && value.length <= maximum && !/[\u0000-\u001f\u007f]/u.test(value));
}

function parsedHighlight(value: unknown): PersistedOfficialHighlight | null {
  if (!isRecord(value) || !exactKeys(value, [
    "id", "position", "type", "name", "familyName", "domainId", "detailAvailability"
  ])) return null;
  if (typeof value.id !== "string" || value.id.length === 0 || value.id.length > 100 ||
    !Number.isInteger(value.position) || (value.position as number) < 1 || (value.position as number) > 20 ||
    typeof value.type !== "string" || !HIGHLIGHT_TYPES.has(value.type) ||
    !boundedNullableText(value.name, 300) || !boundedNullableText(value.familyName, 300) ||
    !boundedNullableText(value.domainId, 160) || typeof value.detailAvailability !== "string" ||
    !DETAIL_AVAILABILITIES.has(value.detailAvailability)) return null;
  const validId = value.type === "USER_PRODUCT" ? /^MLBU\d+$/.test(value.id) : /^MLB\d+$/.test(value.id);
  if (!validId) return null;
  return value as PersistedOfficialHighlight;
}

function parsedTrend(value: unknown): PersistedOfficialTrend | null {
  if (!isRecord(value) || !exactKeys(value, ["keyword", "rank", "group"])) return null;
  if (typeof value.keyword !== "string" || value.keyword.length === 0 || value.keyword.length > 300 ||
    /[\u0000-\u001f\u007f]/u.test(value.keyword) || !Number.isInteger(value.rank) ||
    (value.rank as number) < 0 || (value.rank as number) > 49 ||
    typeof value.group !== "string" || !TREND_GROUPS.has(value.group)) return null;
  return value as PersistedOfficialTrend;
}

function parseOfficialSummary(raw: string | null, categoryStatus: string | null): PersistedOfficialSummary | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.official)) return null;
  const official = parsed.official;
  if (typeof categoryStatus !== "string" || !CATEGORY_STATUSES.has(categoryStatus) ||
    official.categoryStatus !== categoryStatus || official.schemaVersion !== "official-normalized-v1" ||
    typeof official.capturedAt !== "string" || !Number.isFinite(new Date(official.capturedAt).getTime()) ||
    !Number.isInteger(official.evidenceCount) || (official.evidenceCount as number) < 0 || (official.evidenceCount as number) > 100 ||
    typeof official.highlightsStatus !== "string" || !SOURCE_STATUSES.has(official.highlightsStatus as PersistedOfficialSourceStatus) ||
    typeof official.trendsStatus !== "string" || !SOURCE_STATUSES.has(official.trendsStatus as PersistedOfficialSourceStatus) ||
    !Array.isArray(official.highlights) || official.highlights.length > 20 ||
    !Array.isArray(official.trends) || official.trends.length > 50) return null;
  const highlights = official.highlights.map(parsedHighlight);
  const trends = official.trends.map(parsedTrend);
  if (highlights.some((entry) => entry === null) || trends.some((entry) => entry === null)) return null;
  return {
    schemaVersion: "official-normalized-v1",
    capturedAt: official.capturedAt,
    evidenceCount: official.evidenceCount as number,
    highlightsStatus: official.highlightsStatus as PersistedOfficialSourceStatus,
    trendsStatus: official.trendsStatus as PersistedOfficialSourceStatus,
    highlights: highlights as PersistedOfficialHighlight[],
    trends: trends as PersistedOfficialTrend[]
  };
}

function parsedProfile(item: CompletionItemRecord): { profile: ApparelOpportunityProfile; confirmationHash: string } | null {
  if (item.photoStatus !== "confirmed" || !item.currentPhotoEvidenceHash || !item.profileJson) return null;
  const photoEvidence = item.evidences.find((evidence) =>
    evidence.source === "catalog" && evidence.evidenceKey === `catalog-photo:${item.id}` &&
    evidence.contentHash === item.currentPhotoEvidenceHash
  );
  const confirmation = item.evidences.find((evidence) => evidence.evidenceKey === `profile-confirmation:${item.id}`);
  if (!photoEvidence || !confirmation?.rawPayload) return null;
  let rawProfile: unknown;
  let payload: Record<string, unknown> | null = null;
  try {
    rawProfile = JSON.parse(item.profileJson);
    const rawPayload: unknown = JSON.parse(confirmation.rawPayload);
    payload = isRecord(rawPayload) ? rawPayload : null;
  } catch {
    return null;
  }
  if (!payload || JSON.stringify(payload.profile) !== JSON.stringify(rawProfile)) return null;
  let profile: ApparelOpportunityProfile;
  try {
    profile = validateConfirmedProfile(buildCatalogProfile(item), rawProfile);
  } catch {
    return null;
  }
  const planned = planResearchQueries(profile);
  if (planned.length !== item.researchQueries.length || item.researchQueries.some((query, index) =>
    query.status !== "completed" || query.queryText !== planned[index]?.text || query.purpose !== planned[index]?.purpose
  )) return null;
  const confirmedQueries = item.researchQueries.map(({ queryText, purpose }) => ({ text: queryText, purpose }));
  if (JSON.stringify(payload.queries) !== JSON.stringify(confirmedQueries)) return null;
  const usesPhoto = profile.features.some((feature) => feature.source === "photo_observation");
  if (usesPhoto && payload.photoEvidenceHash !== item.currentPhotoEvidenceHash) return null;
  const currentHash = opportunityPrerequisiteHash({
    currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
    profileConfirmationHash: confirmation.contentHash,
    queries: item.researchQueries
  });
  if (item.researchPrerequisiteHash !== currentHash) return null;
  return { profile, confirmationHash: confirmation.contentHash };
}

function signalMatch(profile: ApparelOpportunityProfile, title: string | null): { match: DemandMatch; comparabilityConfirmed: boolean } {
  if (!title) return { match: "not_comparable", comparabilityConfirmed: false };
  const assessment = classifyComparableSignal(profile, title);
  if (assessment.included === true) return { match: "highly_comparable", comparabilityConfirmed: true };
  if (assessment.included === null && RELATED_REASONS.has(assessment.primaryReason)) {
    return { match: "related_with_differences", comparabilityConfirmed: true };
  }
  return { match: "not_comparable", comparabilityConfirmed: false };
}

function highlightTitle(highlight: PersistedOfficialHighlight): string | null {
  const values = [highlight.name, highlight.familyName].filter((value): value is string => Boolean(value));
  return values.length ? [...new Set(values)].join(" ") : null;
}

function demandInputs(profile: ApparelOpportunityProfile, summary: PersistedOfficialSummary): {
  highlights: DemandHighlight[];
  trends: DemandTrend[];
  relatedSignal: boolean;
} {
  const highlights = summary.highlights.map((highlight) => ({
    position: highlight.position,
    ...signalMatch(profile, highlightTitle(highlight))
  }));
  const trends = summary.trends.map((trend) => {
    const match = signalMatch(profile, trend.keyword);
    return { specificTerm: match.match === "highly_comparable" && match.comparabilityConfirmed, ...match };
  });
  return {
    highlights,
    trends,
    relatedSignal: [...highlights, ...trends].some((signal) => signal.match === "related_with_differences" && signal.comparabilityConfirmed)
  };
}

function queryConsistency(item: CompletionItemRecord): OpportunityEvaluationInput["profileStatus"]["queryConsistency"] {
  const queryIds = new Set(item.researchQueries.map((query) => query.id));
  const covered = new Set(item.comparables
    .filter((comparable) => comparable.included === true)
    .flatMap((comparable) => [
      comparable.queryId,
      ...(comparable.queryLinks ?? []).map((link) => link.queryId)
    ])
    .filter((queryId): queryId is string => Boolean(queryId) && queryIds.has(queryId!)));
  if (covered.size === item.researchQueries.length && covered.size > 0) return "consistent";
  if (covered.size >= 2 && covered.size * 2 >= item.researchQueries.length) return "limited_divergence";
  return "mixed";
}

function hasAuditedCategoryConfirmation(item: CompletionItemRecord): boolean {
  if (item.categoryStatus !== "confirmed") return true;
  if (!item.categoryId || !/^MLB\d+$/.test(item.categoryId)) return false;
  return item.evidences.some((evidence) => {
    if (evidence.staleAt !== null) return false;
    if (evidence.evidenceKey !== `category-confirmation:${item.id}` &&
      evidence.evidenceKey !== `category-correction:${item.id}`) return false;
    try {
      const parsed: unknown = JSON.parse(evidence.rawPayload ?? "null");
      if (!isRecord(parsed)) return false;
      return parsed.categoryId === item.categoryId &&
        typeof parsed.reviewedByEmail === "string" && parsed.reviewedByEmail.trim().length > 0 &&
        typeof parsed.reviewedAt === "string" && Number.isFinite(new Date(parsed.reviewedAt).getTime());
    } catch {
      return false;
    }
  });
}

export function deriveOpportunityDecisionForCompletion(item: CompletionItemRecord): DerivedDecisionResult {
  if (item.researchStatus !== "review") {
    return { ok: false, code: "prerequisite_incomplete", issue: `${item.sourceCode ?? item.id}: pesquisa fora de revisão.` };
  }
  const confirmed = parsedProfile(item);
  if (!confirmed) {
    return { ok: false, code: "prerequisite_incomplete", issue: `${item.sourceCode ?? item.id}: foto, perfil, consultas ou hash desatualizado.` };
  }
  if (!hasAuditedCategoryConfirmation(item)) {
    return { ok: false, code: "prerequisite_incomplete", issue: `${item.sourceCode ?? item.id}: categoria sem confirmacao humana auditada.` };
  }
  if (item.comparables.some((comparable) =>
    comparable.included === null ||
    !(comparable.reviewedAt instanceof Date) ||
    !Number.isFinite(comparable.reviewedAt.getTime()) ||
    typeof comparable.reviewedByEmail !== "string" ||
    comparable.reviewedByEmail.trim().length === 0
  )) {
    return { ok: false, code: "comparables_pending", issue: `${item.sourceCode ?? item.id}: há comparáveis pendentes.` };
  }
  if (item.comparables.some((comparable) => [
    comparable.queryId,
    ...(comparable.queryLinks ?? []).map((link) => link.queryId)
  ].some((queryId) => queryId !== null && !item.researchQueries.some((query) => query.id === queryId)))) {
    return { ok: false, code: "comparables_pending", issue: `${item.sourceCode ?? item.id}: comparável ligado a consulta desatualizada.` };
  }
  const summary = parseOfficialSummary(item.analysis, item.categoryStatus);
  if (!summary) {
    return { ok: false, code: "official_summary_invalid", issue: `${item.sourceCode ?? item.id}: resumo oficial normalizado ausente ou inválido.` };
  }
  const official = demandInputs(confirmed.profile, summary);
  const attributesAmbiguous = confirmed.profile.features.some((feature) =>
    feature.source === "photo_observation" && feature.confidence !== "high"
  );
  const decision = evaluateOpportunity({
    comparables: item.comparables.map((comparable) => ({
      included: comparable.included,
      price: comparable.price,
      sellerId: comparable.sellerId,
      sponsored: comparable.sponsored,
      catalogListing: comparable.catalogListing,
      fullShipping: comparable.fullShipping,
      freeShipping: comparable.freeShipping
    })),
    officialEvidence: {
      highlightsStatus: summary.highlightsStatus,
      trendsStatus: summary.trendsStatus,
      highlights: official.highlights,
      trends: official.trends
    },
    profileStatus: {
      categoryStatus: item.categoryStatus as OpportunityEvaluationInput["profileStatus"]["categoryStatus"],
      photoStatus: "confirmed",
      queryConsistency: queryConsistency(item),
      attributesAmbiguous
    }
  });
  return { ok: true, decision };
}

function manifestCodes(batch: CompletionBatchRecord): string[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(batch.sampleManifest ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || batch.targetCount !== 30 || parsed.length !== 30 || batch.items.length !== 30) return null;
  const rows = parsed.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.sourceCode !== "string" || !Number.isInteger(entry.sampleOrder)) return [];
    return [{ sourceCode: entry.sourceCode, sampleOrder: entry.sampleOrder as number }];
  });
  if (rows.length !== 30 || new Set(rows.map((row) => row.sourceCode)).size !== 30 ||
    new Set(rows.map((row) => row.sampleOrder)).size !== 30 ||
    rows.some((row) => row.sampleOrder < 1 || row.sampleOrder > 30)) return null;
  const itemCodes = new Set(batch.items.map((item) => item.sourceCode));
  if (itemCodes.size !== 30 || rows.some((row) => !itemCodes.has(row.sourceCode))) return null;
  return rows.sort((left, right) => left.sampleOrder - right.sampleOrder).map((row) => row.sourceCode);
}

function isPrismaWriteConflict(error: unknown): boolean {
  return isRecord(error) && error.code === "P2034";
}

const completionSelect = {
  id: true,
  projectId: true,
  userId: true,
  studyType: true,
  name: true,
  status: true,
  targetCount: true,
  sampleManifest: true,
  snapshotCompletedAt: true,
  updatedAt: true,
  createdAt: true,
  items: {
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true, batchId: true, createdAt: true, inputName: true, sourceCode: true,
      brand: true, segment: true, garmentType: true, fabricLine: true, sizesJson: true,
      colorsJson: true, rawRow: true, photoStatus: true, currentPhotoEvidenceHash: true,
      profileJson: true, categoryId: true, categoryStatus: true, researchStatus: true, researchPrerequisiteHash: true,
      analysis: true,
      researchQueries: {
        orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
        select: { id: true, queryText: true, purpose: true, status: true }
      },
      evidences: {
        where: { OR: [
          { source: "catalog" },
          { evidenceKey: { startsWith: "profile-confirmation:" } },
          { evidenceKey: { startsWith: "category-confirmation:" } },
          { evidenceKey: { startsWith: "category-correction:" } }
        ] },
        orderBy: [{ capturedAt: "desc" as const }, { id: "desc" as const }],
        select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true, staleAt: true }
      },
      comparables: {
        orderBy: [{ capturedAt: "asc" as const }, { id: "asc" as const }],
        select: {
          id: true, queryId: true, price: true, sellerId: true, sponsored: true,
          catalogListing: true, fullShipping: true, freeShipping: true, included: true,
          reviewedAt: true, reviewedByEmail: true,
          queryLinks: { select: { queryId: true } }
        }
      }
    }
  }
};

export async function completeOpportunityStudy(
  input: { batchId: string; projectId: string; userId: string; now?: Date },
  database: typeof prisma = prisma
): Promise<CompleteOpportunityStudyResult> {
  const completedAt = input.now ?? new Date();
  try {
    return await database.$transaction(async (tx) => {
      const loaded = await tx.sourcingBatch.findFirst({
        where: {
          id: input.batchId,
          projectId: input.projectId,
          userId: input.userId,
          studyType: "catalog_opportunity"
        },
        select: completionSelect
      });
      const batch = loaded as CompletionBatchRecord | null;
      if (!batch) return failure("study_not_found", "Estudo nao encontrado.");
      if (batch.status === "completed") {
        return { ok: true, status: "completed", idempotent: true, updatedItems: 0 };
      }
      if (batch.status !== "review") {
        return failure("study_not_ready", "O estudo precisa estar integralmente em revisão antes da conclusão.", [
          `Status atual: ${batch.status}.`
        ]);
      }
      if (!(batch.snapshotCompletedAt instanceof Date) || !Number.isFinite(batch.snapshotCompletedAt.getTime())) {
        return failure("study_not_ready", "O snapshot integral da pesquisa ainda não foi concluído.");
      }
      const codes = manifestCodes(batch);
      if (!codes) return failure("sample_invalid", "A amostra persistida não corresponde aos 30 itens do manifesto.");
      const byCode = new Map(batch.items.map((item) => [item.sourceCode, item]));
      const decisions: Array<{ item: CompletionItemRecord; decision: OpportunityDecision }> = [];
      for (const code of codes) {
        const item = byCode.get(code)!;
        const derived = deriveOpportunityDecisionForCompletion(item);
        if (!derived.ok) {
          const messages: Record<typeof derived.code, string> = {
            prerequisite_incomplete: "Há pré-requisitos desatualizados ou incompletos.",
            comparables_pending: "Todos os comparáveis precisam ser revisados.",
            official_summary_invalid: "Os sinais oficiais normalizados não permitem reprodução da decisão."
          };
          return failure(derived.code, messages[derived.code], [derived.issue]);
        }
        decisions.push({ item, decision: derived.decision });
      }

      for (const entry of decisions) {
        const updated = await tx.sourcingItem.updateMany({
          where: {
            id: entry.item.id,
            batchId: batch.id,
            researchStatus: "review",
            profileJson: entry.item.profileJson,
            photoStatus: "confirmed",
            currentPhotoEvidenceHash: entry.item.currentPhotoEvidenceHash,
            researchPrerequisiteHash: entry.item.researchPrerequisiteHash
          },
          data: {
            researchStatus: "completed",
            demandLevel: entry.decision.demandLevel,
            competitionLevel: entry.decision.competitionLevel,
            priceEvidenceJson: JSON.stringify(entry.decision.price),
            evidenceConfidence: entry.decision.confidence,
            conclusion: entry.decision.conclusion,
            conclusionReasons: JSON.stringify(entry.decision.conclusionReasons),
            score: null,
            analyzedAt: completedAt
          }
        });
        if (updated.count !== 1) throw new CompletionConflict();
      }
      const completed = await tx.sourcingBatch.updateMany({
        where: {
          id: batch.id,
          projectId: input.projectId,
          userId: input.userId,
          studyType: "catalog_opportunity",
          status: "review",
          updatedAt: batch.updatedAt
        },
        data: { status: "completed" }
      });
      if (completed.count !== 1) throw new CompletionConflict();
      return { ok: true, status: "completed", idempotent: false, updatedItems: decisions.length };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof CompletionConflict || isPrismaWriteConflict(error)) {
      return failure("concurrent_change", "O estudo mudou durante a conclusão; recarregue e tente novamente.");
    }
    throw error;
  }
}
