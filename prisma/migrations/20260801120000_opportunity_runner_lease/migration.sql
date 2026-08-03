-- Migracao estritamente aditiva para a lease do runner de oportunidades.
ALTER TABLE "SourcingItem"
ADD COLUMN "researchLeaseGeneration" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "researchLeaseStartedAt" TIMESTAMP(3),
ADD COLUMN "researchPrerequisiteHash" TEXT,
ADD COLUMN "currentPhotoEvidenceHash" TEXT;
