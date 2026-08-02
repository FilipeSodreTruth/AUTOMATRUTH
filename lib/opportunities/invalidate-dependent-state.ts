import type { Prisma } from "@prisma/client";

type InvalidationTransaction = Pick<Prisma.TransactionClient,
  "sourcingItem" | "sourcingResearchQuery" | "sourcingComparable" | "sourcingEvidence">;

export async function invalidateOpportunityDependents(
  tx: InvalidationTransaction,
  input: {
    itemId: string;
    batchId: string;
    expected?: Prisma.SourcingItemWhereInput;
    data?: Prisma.SourcingItemUpdateManyMutationInput;
    preserveProfileConfirmation?: boolean;
    staleAllOfficialEvidence?: boolean;
    at: Date;
  }
): Promise<boolean> {
  const updated = await tx.sourcingItem.updateMany({
    where: { id: input.itemId, batchId: input.batchId, ...input.expected },
    data: {
      researchStatus: "pending",
      researchError: null,
      researchLeaseGeneration: { increment: 1 },
      researchLeaseStartedAt: null,
      researchPrerequisiteHash: null,
      analysis: null,
      demandLevel: null,
      competitionLevel: null,
      priceEvidenceJson: null,
      evidenceConfidence: null,
      conclusion: null,
      conclusionReasons: null,
      score: null,
      analyzedAt: null,
      ...input.data
    }
  });
  if (updated.count !== 1) return false;

  await tx.sourcingResearchQuery.deleteMany({ where: { itemId: input.itemId } });
  await tx.sourcingComparable.updateMany({
    where: { itemId: input.itemId },
    data: {
      included: null,
      inclusionReasons: null,
      exclusionReasons: null,
      comparisonConfidence: null,
      reviewedByEmail: null,
      reviewedAt: null
    }
  });
  if (input.staleAllOfficialEvidence) {
    await tx.sourcingEvidence.updateMany({
      where: { itemId: input.itemId, source: "ml_official" },
      data: { staleAt: input.at }
    });
  }
  const staleEvidence: Prisma.SourcingEvidenceWhereInput[] = [
    { source: { in: input.staleAllOfficialEvidence
      ? ["public_page", "ml_official_category_validation"]
      : ["ml_official", "public_page", "ml_official_category_validation"] } },
    { evidenceKey: { startsWith: `category-confirmation:${input.itemId}` } },
    { evidenceKey: { startsWith: `category-correction:${input.itemId}` } }
  ];
  if (!input.preserveProfileConfirmation) {
    staleEvidence.push({ evidenceKey: { startsWith: `profile-confirmation:${input.itemId}` } });
  }
  await tx.sourcingEvidence.updateMany({
    where: {
      itemId: input.itemId,
      staleAt: null,
      OR: staleEvidence
    },
    data: { staleAt: input.at }
  });
  return true;
}
