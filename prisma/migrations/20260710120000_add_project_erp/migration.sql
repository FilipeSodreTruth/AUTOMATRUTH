-- AlterTable: ERP de destino do projeto (bling | olist), default bling.
-- Migracao aditiva: todos os projetos existentes ficam "bling" sem backfill.
ALTER TABLE "Project" ADD COLUMN "erp" TEXT NOT NULL DEFAULT 'bling';
