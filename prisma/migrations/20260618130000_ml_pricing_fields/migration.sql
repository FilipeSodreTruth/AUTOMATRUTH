-- AlterTable: precificacao ML por produto (gerada em lote no projeto)
ALTER TABLE "ProductReview" ADD COLUMN "mlSuggestedPrice" DOUBLE PRECISION;
ALTER TABLE "ProductReview" ADD COLUMN "mlCompetitorAverage" DOUBLE PRECISION;
ALTER TABLE "ProductReview" ADD COLUMN "mlShippingCost" DOUBLE PRECISION;
ALTER TABLE "ProductReview" ADD COLUMN "mlFeePercent" DOUBLE PRECISION;
ALTER TABLE "ProductReview" ADD COLUMN "mlPricedAt" TIMESTAMP(3);
