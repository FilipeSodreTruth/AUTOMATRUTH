-- Sourcing: analisar uma lista de produtos no marketplace e escolher os melhores.
CREATE TABLE "SourcingBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "targetCount" INTEGER NOT NULL DEFAULT 20,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SourcingBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SourcingItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "inputName" TEXT NOT NULL,
    "cost" DOUBLE PRECISION,
    "matched" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER,
    "analysis" TEXT,
    "chosen" BOOLEAN NOT NULL DEFAULT false,
    "analyzedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SourcingItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SourcingItem_batchId_idx" ON "SourcingItem"("batchId");
ALTER TABLE "SourcingItem" ADD CONSTRAINT "SourcingItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "SourcingBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
