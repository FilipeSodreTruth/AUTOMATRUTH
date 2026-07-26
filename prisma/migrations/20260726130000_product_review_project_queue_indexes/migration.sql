-- Consultas da fila/dashboard e da precificacao sempre comecam pelo projeto e
-- ordenam por criacao. Sem estes indices, projetos grandes faziam varredura e
-- ordenacao da tabela inteira ate exceder o statement_timeout do Supabase.
SET LOCAL statement_timeout = 0;

CREATE INDEX "ProductReview_projectId_createdAt_idx" ON "ProductReview"("projectId", "createdAt");
CREATE INDEX "ProductReview_projectId_relationType_createdAt_idx" ON "ProductReview"("projectId", "relationType", "createdAt");

-- A precificacao busca somente o melhor candidato de cada produto por score.
CREATE INDEX "MercadoLivreCandidate_productReviewId_score_createdAt_idx" ON "MercadoLivreCandidate"("productReviewId", "score", "createdAt");
