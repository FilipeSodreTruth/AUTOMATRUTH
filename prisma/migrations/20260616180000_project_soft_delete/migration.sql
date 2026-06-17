-- AlterTable: soft-delete de projeto (lixeira). NULL = ativo; preenchido = na lixeira.
ALTER TABLE "Project" ADD COLUMN "deletedAt" TIMESTAMP(3);
