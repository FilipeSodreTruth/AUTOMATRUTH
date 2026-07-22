-- Atribuicao de quem aprovou o texto (para o Relatorio de produtos).
-- Colunas nullable: seguro em tabela existente; historico fica NULL.
ALTER TABLE "AiGeneration" ADD COLUMN "approvedById" TEXT;
ALTER TABLE "AiGeneration" ADD COLUMN "approvedByEmail" TEXT;
ALTER TABLE "AiGeneration" ADD COLUMN "approvedAt" TIMESTAMP(3);
