-- AlterTable: tokens por imagem gerada
ALTER TABLE "ProductImage" ADD COLUMN "tokensTotal" INTEGER;
ALTER TABLE "ProductImage" ADD COLUMN "tokensInput" INTEGER;
ALTER TABLE "ProductImage" ADD COLUMN "tokensOutput" INTEGER;

-- CreateTable: snapshot dos limites de taxa do Codex (singleton)
CREATE TABLE "CodexUsage" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "planType" TEXT,
    "primaryPercent" DOUBLE PRECISION,
    "primaryWindowMin" INTEGER,
    "primaryResetsAt" TIMESTAMP(3),
    "secondaryPercent" DOUBLE PRECISION,
    "secondaryWindowMin" INTEGER,
    "secondaryResetsAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodexUsage_pkey" PRIMARY KEY ("id")
);
