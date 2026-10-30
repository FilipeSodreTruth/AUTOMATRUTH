-- AlterTable
ALTER TABLE "Project" ADD COLUMN "requiredPhotoCount" INTEGER NOT NULL DEFAULT 6;

-- Projetos existentes preservam o limite atual. Projetos criados depois desta
-- migration recebem o default de 6.
UPDATE "Project" SET "requiredPhotoCount" = 4;
