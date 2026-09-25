-- Auditoria append-only: uma linha por imagem gerada pelo robô local.
CREATE TABLE "CodexImageUsage" (
    "id" TEXT NOT NULL,
    "operatorUserId" TEXT,
    "projectId" TEXT,
    "projectName" TEXT,
    "productReviewId" TEXT,
    "productName" TEXT,
    "slot" TEXT NOT NULL,
    "generatedImage" BOOLEAN NOT NULL DEFAULT true,
    "codexAccountEmail" TEXT,
    "tokensTotal" INTEGER,
    "tokensInput" INTEGER,
    "tokensOutput" INTEGER,
    "weeklyUsedPercent" DOUBLE PRECISION,
    "weeklyWindowMin" INTEGER,
    "weeklyResetsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodexImageUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CodexImageUsage_createdAt_idx" ON "CodexImageUsage"("createdAt");
CREATE INDEX "CodexImageUsage_operatorUserId_createdAt_idx" ON "CodexImageUsage"("operatorUserId", "createdAt");
CREATE INDEX "CodexImageUsage_codexAccountEmail_weeklyResetsAt_idx" ON "CodexImageUsage"("codexAccountEmail", "weeklyResetsAt");
