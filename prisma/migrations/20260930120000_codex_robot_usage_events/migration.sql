CREATE TABLE "CodexRobotUsageEvent" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT,
    "operatorEmail" TEXT,
    "codexAccountEmail" TEXT,
    "projectId" TEXT,
    "productReviewId" TEXT,
    "slot" TEXT,
    "tokensTotal" INTEGER NOT NULL DEFAULT 0,
    "primaryPercent" DOUBLE PRECISION,
    "primaryDeltaPercent" DOUBLE PRECISION,
    "primaryResetsAt" TIMESTAMP(3),
    "secondaryPercent" DOUBLE PRECISION,
    "secondaryDeltaPercent" DOUBLE PRECISION,
    "secondaryResetsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CodexRobotUsageEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CodexRobotUsageEvent_codexAccountEmail_secondaryResetsAt_createdAt_idx"
    ON "CodexRobotUsageEvent"("codexAccountEmail", "secondaryResetsAt", "createdAt");
CREATE INDEX "CodexRobotUsageEvent_operatorId_createdAt_idx"
    ON "CodexRobotUsageEvent"("operatorId", "createdAt");
