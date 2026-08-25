-- Ledger append-only de exclusao de produto (ver comentario do model no schema).
CREATE TABLE IF NOT EXISTS "DeletedProductLog" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'delete',
    "productReviewId" TEXT NOT NULL,
    "productName" TEXT,
    "sku" TEXT,
    "projectId" TEXT,
    "projectName" TEXT,
    "wasFinalized" BOOLEAN NOT NULL DEFAULT false,
    "finalizedAt" TIMESTAMP(3),
    "workStartedAt" TIMESTAMP(3),
    "importedAt" TIMESTAMP(3),
    "creditedEmail" TEXT,
    "deletedByEmail" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedProductLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeletedProductLog_productReviewId_key" ON "DeletedProductLog"("productReviewId");
CREATE INDEX IF NOT EXISTS "DeletedProductLog_projectId_deletedAt_idx" ON "DeletedProductLog"("projectId", "deletedAt");
CREATE INDEX IF NOT EXISTS "DeletedProductLog_deletedAt_idx" ON "DeletedProductLog"("deletedAt");
