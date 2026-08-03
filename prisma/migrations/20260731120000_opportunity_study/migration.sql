-- Persistencia aditiva do estudo de oportunidades. Nenhum dado legado de
-- sourcing e removido, reescrito ou tornado obrigatorio.
ALTER TABLE "SourcingBatch"
ADD COLUMN "marketplace" TEXT NOT NULL DEFAULT 'mercado_livre',
ADD COLUMN "studyType" TEXT NOT NULL DEFAULT 'legacy',
ADD COLUMN "sampleSeed" TEXT,
ADD COLUMN "sampleStrategy" TEXT,
ADD COLUMN "sampleManifest" TEXT,
ADD COLUMN "sourceFileName" TEXT,
ADD COLUMN "sourceHash" TEXT,
ADD COLUMN "sourcePdfUrl" TEXT,
ADD COLUMN "snapshotStartedAt" TIMESTAMP(3),
ADD COLUMN "snapshotCompletedAt" TIMESTAMP(3);

ALTER TABLE "SourcingItem"
ADD COLUMN "sourceCode" TEXT,
ADD COLUMN "brand" TEXT,
ADD COLUMN "segment" TEXT,
ADD COLUMN "garmentType" TEXT,
ADD COLUMN "fabricLine" TEXT,
ADD COLUMN "sizesJson" TEXT,
ADD COLUMN "colorsJson" TEXT,
ADD COLUMN "sourcePhotoRef" TEXT,
ADD COLUMN "sourcePage" INTEGER,
ADD COLUMN "photoStatus" TEXT,
ADD COLUMN "photoUrl" TEXT,
ADD COLUMN "profileJson" TEXT,
ADD COLUMN "categoryId" TEXT,
ADD COLUMN "categoryStatus" TEXT,
ADD COLUMN "demandLevel" TEXT,
ADD COLUMN "competitionLevel" TEXT,
ADD COLUMN "priceEvidenceJson" TEXT,
ADD COLUMN "evidenceConfidence" TEXT,
ADD COLUMN "conclusion" TEXT,
ADD COLUMN "conclusionReasons" TEXT,
ADD COLUMN "researchStatus" TEXT,
ADD COLUMN "researchError" TEXT,
ADD COLUMN "finalistProductReviewId" TEXT;

CREATE TABLE "SourcingResearchQuery" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "queryText" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "categoryId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourcingResearchQuery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SourcingComparable" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "queryId" TEXT,
    "mlItemId" TEXT,
    "mlProductId" TEXT,
    "permalink" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "price" DOUBLE PRECISION,
    "sellerId" TEXT,
    "position" INTEGER,
    "sponsored" BOOLEAN,
    "catalogListing" BOOLEAN,
    "fullShipping" BOOLEAN,
    "freeShipping" BOOLEAN,
    "included" BOOLEAN,
    "inclusionReasons" TEXT,
    "exclusionReasons" TEXT,
    "comparisonConfidence" TEXT,
    "reviewedByEmail" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rawData" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourcingComparable_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SourcingEvidence" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "itemId" TEXT,
    "queryId" TEXT,
    "source" TEXT NOT NULL,
    "evidenceKey" TEXT NOT NULL,
    "url" TEXT,
    "rawPayload" TEXT,
    "visualUrl" TEXT,
    "contentHash" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "staleAt" TIMESTAMP(3),

    CONSTRAINT "SourcingEvidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SourcingResearchQuery_itemId_queryText_key"
ON "SourcingResearchQuery"("itemId", "queryText");

CREATE INDEX "SourcingResearchQuery_itemId_status_idx"
ON "SourcingResearchQuery"("itemId", "status");

CREATE UNIQUE INDEX "SourcingComparable_itemId_permalink_key"
ON "SourcingComparable"("itemId", "permalink");

CREATE INDEX "SourcingComparable_itemId_included_idx"
ON "SourcingComparable"("itemId", "included");

CREATE UNIQUE INDEX "SourcingEvidence_batchId_evidenceKey_contentHash_key"
ON "SourcingEvidence"("batchId", "evidenceKey", "contentHash");

CREATE INDEX "SourcingEvidence_itemId_source_capturedAt_idx"
ON "SourcingEvidence"("itemId", "source", "capturedAt");

ALTER TABLE "SourcingResearchQuery"
ADD CONSTRAINT "SourcingResearchQuery_itemId_fkey"
FOREIGN KEY ("itemId") REFERENCES "SourcingItem"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SourcingComparable"
ADD CONSTRAINT "SourcingComparable_itemId_fkey"
FOREIGN KEY ("itemId") REFERENCES "SourcingItem"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SourcingComparable"
ADD CONSTRAINT "SourcingComparable_queryId_fkey"
FOREIGN KEY ("queryId") REFERENCES "SourcingResearchQuery"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SourcingEvidence"
ADD CONSTRAINT "SourcingEvidence_batchId_fkey"
FOREIGN KEY ("batchId") REFERENCES "SourcingBatch"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SourcingEvidence"
ADD CONSTRAINT "SourcingEvidence_itemId_fkey"
FOREIGN KEY ("itemId") REFERENCES "SourcingItem"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SourcingEvidence"
ADD CONSTRAINT "SourcingEvidence_queryId_fkey"
FOREIGN KEY ("queryId") REFERENCES "SourcingResearchQuery"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
