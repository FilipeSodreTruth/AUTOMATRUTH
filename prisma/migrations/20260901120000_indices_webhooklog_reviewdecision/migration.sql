-- WebhookLog e ReviewDecision estavam sem indice em producao: 75k varreduras
-- sequenciais em 290k linhas (8,8 bilhoes de linhas lidas a toa) e 124k na
-- ReviewDecision. Ver HANDOFF 2026-09-01.
--
-- EM PRODUCAO estes indices ja foram criados com CREATE INDEX CONCURRENTLY
-- (fora de transacao, sem travar escrita numa tabela de 779 MB) e a migration
-- foi marcada com `prisma migrate resolve --applied`. O IF NOT EXISTS abaixo
-- e para os outros ambientes; CONCURRENTLY nao pode entrar aqui porque o Prisma
-- roda cada migration dentro de uma transacao.
CREATE INDEX IF NOT EXISTS "WebhookLog_productReviewId_createdAt_idx" ON "WebhookLog"("productReviewId", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookLog_type_createdAt_idx" ON "WebhookLog"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookLog_projectId_createdAt_idx" ON "WebhookLog"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "ReviewDecision_productReviewId_idx" ON "ReviewDecision"("productReviewId");
