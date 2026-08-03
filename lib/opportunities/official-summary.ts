import type {
  EvidenceAvailability,
  OfficialResearchResult
} from "./ml-official";

export type PersistedOfficialSourceStatus = "available" | "partial" | "unavailable";

export type PersistedOfficialHighlight = {
  id: string;
  position: number;
  type: "ITEM" | "PRODUCT" | "USER_PRODUCT";
  name: string | null;
  familyName: string | null;
  domainId: string | null;
  detailAvailability: EvidenceAvailability | "not_requested";
};

export type PersistedOfficialTrend = {
  keyword: string;
  rank: number;
  group: "growing" | "desired" | "popular";
};

export type PersistedOfficialSummary = {
  schemaVersion: "official-normalized-v1";
  prerequisiteHash: string;
  capturedAt: string;
  evidenceCount: number;
  highlightsStatus: PersistedOfficialSourceStatus;
  trendsStatus: PersistedOfficialSourceStatus;
  highlights: PersistedOfficialHighlight[];
  trends: PersistedOfficialTrend[];
};

function sourceStatus(availability: EvidenceAvailability | undefined): PersistedOfficialSourceStatus {
  if (availability === "available" || availability === "empty") return "available";
  if (availability === "partial") return "partial";
  return "unavailable";
}

function boundedText(value: string | null, maximum: number): string | null {
  if (value === null) return null;
  const clean = value.trim().replace(/\s+/gu, " ");
  return clean ? clean.slice(0, maximum) : null;
}

export function buildPersistedOfficialSummary(
  result: OfficialResearchResult,
  prerequisiteHash: string
): PersistedOfficialSummary {
  const highlightsEvidence = result.evidence.find((evidence) => evidence.kind === "highlights");
  const trendsEvidence = result.evidence.find((evidence) => evidence.kind === "trends");
  return {
    schemaVersion: "official-normalized-v1",
    prerequisiteHash,
    capturedAt: result.capturedAt,
    evidenceCount: result.evidence.length,
    highlightsStatus: sourceStatus(highlightsEvidence?.availability),
    trendsStatus: sourceStatus(trendsEvidence?.availability),
    highlights: result.highlights.slice(0, 20).map((highlight) => ({
      id: highlight.id.slice(0, 100),
      position: highlight.position,
      type: highlight.type,
      name: boundedText(highlight.detail?.name ?? null, 300),
      familyName: boundedText(highlight.detail?.familyName ?? null, 300),
      domainId: boundedText(highlight.detail?.domainId ?? null, 160),
      detailAvailability: highlight.detailAvailability
    })),
    trends: result.trends.slice(0, 50).map((trend) => ({
      keyword: boundedText(trend.keyword, 300) ?? "",
      rank: trend.rank,
      group: trend.group
    })).filter((trend) => trend.keyword !== "")
  };
}
