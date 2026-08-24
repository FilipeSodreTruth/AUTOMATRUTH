-- Quem aprovou a foto e quando (espelha AiGeneration.approvedBy*). Nullable e sem
-- backfill: fotos aprovadas antes desta migration ficam sem dono, e o relatorio
-- cai no updatedAt. Nenhum dado existente e alterado.
ALTER TABLE "ProductImage" ADD COLUMN IF NOT EXISTS "approvedByEmail" TEXT;
ALTER TABLE "ProductImage" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);

-- O relatorio filtra foto aprovada por data; sem indice era varredura da tabela.
CREATE INDEX IF NOT EXISTS "ProductImage_status_approvedAt_idx" ON "ProductImage"("status", "approvedAt");
