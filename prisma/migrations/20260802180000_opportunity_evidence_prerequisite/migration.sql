ALTER TABLE "SourcingEvidence"
ADD COLUMN "prerequisiteHash" TEXT;

CREATE INDEX "SourcingEvidence_cache_prerequisite_idx"
ON "SourcingEvidence"("itemId", "queryId", "source", "prerequisiteHash", "evidenceKey", "staleAt");
