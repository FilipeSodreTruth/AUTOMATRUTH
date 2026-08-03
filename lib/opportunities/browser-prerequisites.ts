import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const CONTENT_HASH = /^[a-f0-9]{64}$/;

export const opportunityPrerequisiteSelect = {
  id: true,
  batchId: true,
  photoStatus: true,
  currentPhotoEvidenceHash: true,
  profileJson: true,
  researchQueries: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, queryText: true, purpose: true, createdAt: true }
  },
  evidences: {
    where: { OR: [{ source: "catalog" }, { evidenceKey: { startsWith: "profile-confirmation:" } }] },
    orderBy: [{ capturedAt: "desc" as const }, { id: "desc" as const }],
    select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
  }
} satisfies Prisma.SourcingItemSelect;

type PrerequisiteRecord = {
  id: string;
  batchId: string;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  profileJson: string | null;
  researchQueries: Array<{ id: string; queryText: string; purpose: string }>;
  evidences: Array<{
    source: string;
    evidenceKey: string;
    contentHash: string;
    rawPayload: string | null;
  }>;
};

export type OpportunityPrerequisiteIdentity = {
  photoEvidenceHash: string;
  profileConfirmationHash: string;
  prerequisiteHash: string;
  queries: Array<{ id: string; queryText: string; purpose: string }>;
};

export function verifyOpportunityBrowserPrerequisites(
  item: PrerequisiteRecord
): OpportunityPrerequisiteIdentity | null {
  const photoEvidenceHash = item.currentPhotoEvidenceHash;
  if (item.photoStatus !== "confirmed" || !photoEvidenceHash || !CONTENT_HASH.test(photoEvidenceHash)) {
    return null;
  }
  const photo = item.evidences.find((evidence) =>
    evidence.source === "catalog" && evidence.evidenceKey === `catalog-photo:${item.id}` &&
    evidence.contentHash === photoEvidenceHash
  );
  const confirmation = item.evidences.find((evidence) =>
    evidence.evidenceKey === `profile-confirmation:${item.id}` && CONTENT_HASH.test(evidence.contentHash)
  );
  if (!photo || !confirmation?.rawPayload || !item.profileJson) return null;
  if (item.researchQueries.length < 3 || item.researchQueries.length > 5) return null;
  if (item.researchQueries.some((query) =>
    !query.id || !query.queryText.trim() || query.queryText.length > 200 || !query.purpose.trim()
  )) return null;

  try {
    const profile: unknown = JSON.parse(item.profileJson);
    const audit: unknown = JSON.parse(confirmation.rawPayload);
    if (!isRecord(audit)) return null;
    const confirmedQueries = item.researchQueries.map(({ queryText, purpose }) => ({ text: queryText, purpose }));
    if (
      JSON.stringify(audit.profile) !== JSON.stringify(profile) ||
      JSON.stringify(audit.queries) !== JSON.stringify(confirmedQueries) ||
      audit.photoEvidenceHash !== photoEvidenceHash ||
      audit.profileContentHash !== confirmation.contentHash
    ) return null;

    const queries = item.researchQueries.map(({ id, queryText, purpose }) => ({ id, queryText, purpose }));
    const profileConfirmationHash = confirmation.contentHash;
    const prerequisiteHash = createHash("sha256").update(canonicalJson({
      photoEvidenceHash,
      profileConfirmationHash,
      profile,
      queries
    })).digest("hex");
    return { photoEvidenceHash, profileConfirmationHash, prerequisiteHash, queries };
  } catch {
    return null;
  }
}

export async function loadOpportunityProfileConfirmationHash(
  item: Omit<PrerequisiteRecord, "evidences">,
  database: Pick<typeof prisma, "sourcingEvidence"> = prisma
): Promise<string | null> {
  const evidences = await database.sourcingEvidence.findMany({
    where: {
      batchId: item.batchId,
      itemId: item.id,
      OR: [
        { source: "catalog", evidenceKey: `catalog-photo:${item.id}` },
        { evidenceKey: `profile-confirmation:${item.id}` }
      ]
    },
    orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
    select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
  });
  return verifyOpportunityBrowserPrerequisites({ ...item, evidences })?.profileConfirmationHash ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
