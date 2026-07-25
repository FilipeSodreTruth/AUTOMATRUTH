-- Conjuntos curados de concorrentes ML por produto-pai. A migration e somente
-- aditiva para preservar rodadas e snapshots existentes.
CREATE TABLE "ProductMlCompetitorSet" (
    "id" TEXT NOT NULL,
    "rootProductReviewId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'needs_review',
    "identityFingerprint" TEXT NOT NULL,
    "lastRefreshedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMlCompetitorSet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductMlCompetitorSelection" (
    "id" TEXT NOT NULL,
    "competitorSetId" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "sellerId" TEXT,
    "catalogProductId" TEXT,
    "title" TEXT,
    "permalink" TEXT,
    "imageUrl" TEXT,
    "attributes" TEXT,
    "rawData" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastCapturedPrice" DOUBLE PRECISION,
    "lastCapturedAt" TIMESTAMP(3),
    "lastCaptureStatus" TEXT NOT NULL DEFAULT 'selected',
    "selectedById" TEXT,
    "selectedByEmail" TEXT,
    "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMlCompetitorSelection_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PricingCompetitor" ADD COLUMN "competitorSelectionId" TEXT;

CREATE UNIQUE INDEX "ProductMlCompetitorSet_rootProductReviewId_key" ON "ProductMlCompetitorSet"("rootProductReviewId");
CREATE UNIQUE INDEX "ProductMlCompetitorSelection_competitorSetId_mlItemId_key" ON "ProductMlCompetitorSelection"("competitorSetId", "mlItemId");
CREATE INDEX "ProductMlCompetitorSelection_competitorSetId_isActive_idx" ON "ProductMlCompetitorSelection"("competitorSetId", "isActive");

ALTER TABLE "ProductMlCompetitorSet" ADD CONSTRAINT "ProductMlCompetitorSet_rootProductReviewId_fkey" FOREIGN KEY ("rootProductReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductMlCompetitorSelection" ADD CONSTRAINT "ProductMlCompetitorSelection_competitorSetId_fkey" FOREIGN KEY ("competitorSetId") REFERENCES "ProductMlCompetitorSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PricingCompetitor" ADD CONSTRAINT "PricingCompetitor_competitorSelectionId_fkey" FOREIGN KEY ("competitorSelectionId") REFERENCES "ProductMlCompetitorSelection"("id") ON DELETE SET NULL ON UPDATE CASCADE;
