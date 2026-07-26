ALTER TABLE "ProductMlCompetitorSet"
ADD COLUMN "refreshFlowId" TEXT,
ADD COLUMN "refreshExpectedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "refreshCompletedCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ProductMlCompetitorSelection"
ADD COLUMN "refreshFlowId" TEXT,
ADD COLUMN "lastRefreshFlowId" TEXT;

CREATE INDEX "ProductMlCompetitorSelection_competitorSetId_refreshFlowId_idx"
ON "ProductMlCompetitorSelection"("competitorSetId", "refreshFlowId");

CREATE INDEX "ProductMlCompetitorSelection_competitorSetId_lastRefreshFlowId_idx"
ON "ProductMlCompetitorSelection"("competitorSetId", "lastRefreshFlowId");
