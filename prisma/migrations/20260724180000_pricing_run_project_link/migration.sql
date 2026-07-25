-- Precificacao por projeto: PricingRun ganha projectId (rodadas disparadas por
-- "Gerar precos ML" ficam visiveis para todo mundo com acesso ao projeto, nao
-- so quem clicou) e PricingProductResult ganha productReviewId (sincroniza
-- agregados de volta no ProductReview). Nullable/aditivo: rodadas avulsas
-- existentes continuam com projectId/productReviewId NULL.
ALTER TABLE "PricingRun" ADD COLUMN "projectId" TEXT;
ALTER TABLE "PricingRun" ADD CONSTRAINT "PricingRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PricingProductResult" ADD COLUMN "productReviewId" TEXT;
ALTER TABLE "PricingProductResult" ADD CONSTRAINT "PricingProductResult_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;
