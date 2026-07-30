-- AlterTable
ALTER TABLE "ProductReview" ADD COLUMN     "pricingBuyerFreeShipping" BOOLEAN;

-- AlterTable
ALTER TABLE "PricingRun" ADD COLUMN     "processedRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "skippedRows" INTEGER NOT NULL DEFAULT 0;
