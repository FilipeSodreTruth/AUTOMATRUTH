-- AlterTable
ALTER TABLE "PricingProductResult" ADD COLUMN     "categoryPath" TEXT;

-- RenameIndex
ALTER INDEX "MarketplacePriceApproval_projectId_productReviewId_marketplace_" RENAME TO "MarketplacePriceApproval_projectId_productReviewId_marketpl_key";

-- RenameIndex
ALTER INDEX "ProductMlCompetitorSelection_competitorSetId_lastRefreshFlowId_" RENAME TO "ProductMlCompetitorSelection_competitorSetId_lastRefreshFlo_idx";
