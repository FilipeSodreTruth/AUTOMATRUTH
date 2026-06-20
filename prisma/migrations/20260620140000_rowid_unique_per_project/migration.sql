-- rowId deixa de ser unico global e passa a ser unico POR PROJETO, para que o
-- mesmo produto importado em projetos diferentes vire registros independentes
-- (em vez de mover/compartilhar o mesmo registro entre projetos).
DROP INDEX IF EXISTS "ProductReview_rowId_key";
CREATE UNIQUE INDEX "ProductReview_projectId_rowId_key" ON "ProductReview"("projectId", "rowId");
