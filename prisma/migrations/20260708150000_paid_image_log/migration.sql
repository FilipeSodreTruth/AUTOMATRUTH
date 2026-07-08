-- CreateTable: Ledger APPEND-ONLY de chamadas PAGAS de geracao de imagem (OpenAI)
CREATE TABLE "PaidImageLog" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'worker',
    "backfillKey" TEXT,
    "productReviewId" TEXT,
    "productName" TEXT,
    "sku" TEXT,
    "slot" TEXT NOT NULL,
    "projectId" TEXT,
    "projectName" TEXT,
    "userId" TEXT,
    "userEmail" TEXT,
    "teamId" TEXT,
    "teamName" TEXT,
    "keyEnvVar" TEXT,
    "model" TEXT NOT NULL,
    "quality" TEXT NOT NULL,
    "costUsd" DOUBLE PRECISION NOT NULL,
    "tokensTotal" INTEGER,
    "tokensInput" INTEGER,
    "tokensOutput" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaidImageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaidImageLog_backfillKey_key" ON "PaidImageLog"("backfillKey");

-- CreateIndex
CREATE INDEX "PaidImageLog_teamId_createdAt_idx" ON "PaidImageLog"("teamId", "createdAt");

-- CreateIndex
CREATE INDEX "PaidImageLog_userId_createdAt_idx" ON "PaidImageLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PaidImageLog_createdAt_idx" ON "PaidImageLog"("createdAt");
