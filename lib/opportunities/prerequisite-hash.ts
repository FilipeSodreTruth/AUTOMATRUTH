import { createHash } from "node:crypto";

export type OpportunityPrerequisiteHashInput = {
  currentPhotoEvidenceHash: string | null;
  profileConfirmationHash: string | null;
  categoryConfirmationHash: string | null;
  queries: Array<{ id: string; queryText: string; purpose: string }>;
};

export function opportunityPrerequisiteHash(input: OpportunityPrerequisiteHashInput): string {
  return createHash("sha256").update(JSON.stringify({
    photoEvidenceHash: input.currentPhotoEvidenceHash,
    profileConfirmationHash: input.profileConfirmationHash,
    categoryConfirmationHash: input.categoryConfirmationHash,
    queries: input.queries.map(({ id, queryText, purpose }) => ({ id, queryText, purpose }))
  })).digest("hex");
}
