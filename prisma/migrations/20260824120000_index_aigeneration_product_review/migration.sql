-- AiGeneration nao tinha NENHUM indice, nem na FK. O relatorio de produtos
-- (app/relatorios) carrega as geracoes de ~7 mil produtos de uma vez e o
-- Postgres varria a tabela inteira.
-- Indice comum (nao CONCURRENTLY): o Prisma roda a migration dentro de uma
-- transacao e CONCURRENTLY nao pode. Com ~6,5 mil linhas o lock e irrelevante.
CREATE INDEX IF NOT EXISTS "AiGeneration_productReviewId_createdAt_idx"
  ON "AiGeneration"("productReviewId", "createdAt" DESC);

-- Usado pelo query que lista as geracoes com texto aprovado (mesmo relatorio).
CREATE INDEX IF NOT EXISTS "AiGeneration_status_idx"
  ON "AiGeneration"("status");
