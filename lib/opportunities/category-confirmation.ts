import { createHash } from "node:crypto";

const CONTENT_HASH = /^[a-f0-9]{64}$/;

type CategoryEvidence = {
  source: string;
  evidenceKey: string;
  contentHash: string;
  rawPayload: string | null;
  staleAt: Date | null;
};

export type VerifiedCategoryConfirmation = {
  categoryId: string;
  confirmationHash: string;
  officialValidationHash: string;
  evidenceType: "category_confirmation" | "category_correction";
};

export function verifyCategoryConfirmation(input: {
  itemId: string;
  categoryId: string | null;
  categoryStatus: string | null;
  evidences: CategoryEvidence[];
}): VerifiedCategoryConfirmation | null {
  if (input.categoryStatus !== "confirmed" || !input.categoryId || !/^MLB\d+$/.test(input.categoryId)) return null;
  for (const evidence of input.evidences) {
    if (evidence.staleAt !== null || evidence.source !== "human_correction" || !evidence.rawPayload ||
      !CONTENT_HASH.test(evidence.contentHash) ||
      (evidence.evidenceKey !== `category-confirmation:${input.itemId}` &&
        evidence.evidenceKey !== `category-correction:${input.itemId}`)) continue;
    if (createHash("sha256").update(evidence.rawPayload).digest("hex") !== evidence.contentHash) continue;
    try {
      const parsed: unknown = JSON.parse(evidence.rawPayload);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const audit = parsed as Record<string, unknown>;
      if ((audit.evidenceType !== "category_confirmation" && audit.evidenceType !== "category_correction") ||
        audit.categoryId !== input.categoryId || !CONTENT_HASH.test(String(audit.officialValidationHash ?? "")) ||
        typeof audit.reviewedByEmail !== "string" || !audit.reviewedByEmail.trim() ||
        typeof audit.reviewedAt !== "string" || !Number.isFinite(new Date(audit.reviewedAt).getTime())) continue;
      const officialValidationHash = String(audit.officialValidationHash);
      const proof = input.evidences.some((candidate) => candidate.staleAt === null &&
        candidate.contentHash === officialValidationHash && (
          (candidate.source === "ml_official" && candidate.evidenceKey === `ml:category:${input.categoryId}`) ||
          (candidate.source === "ml_official_category_validation" && candidate.evidenceKey === `ml:category-validation:${input.categoryId}`)
        ));
      if (!proof) continue;
      return {
        categoryId: input.categoryId,
        confirmationHash: evidence.contentHash,
        officialValidationHash,
        evidenceType: audit.evidenceType
      };
    } catch {
      continue;
    }
  }
  return null;
}
