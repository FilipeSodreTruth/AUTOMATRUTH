-- Persistencia aditiva para rodadas, configuracoes, aprovacoes e envios
-- multicanal. Nenhuma coluna existente e alterada ou removida.
ALTER TABLE "PricingRun"
ADD COLUMN "marketplace" TEXT NOT NULL DEFAULT 'mercado_livre',
ADD COLUMN "policyVersion" TEXT,
ADD COLUMN "sellerType" TEXT;

CREATE TYPE "BlingPricePushBatchStatus" AS ENUM ('preview', 'processing', 'partial', 'success', 'failed', 'expired');

CREATE TABLE "ProjectMarketplaceConfig" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL,
    "blingStoreId" TEXT,
    "blingStoreName" TEXT,
    "sellerType" TEXT DEFAULT 'cnpj',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectMarketplaceConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MarketplacePriceApproval" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "pricingProductResultId" TEXT,
    "pricingListingScenarioId" TEXT,
    "marketplace" TEXT NOT NULL,
    "approvedPriceCents" INTEGER NOT NULL,
    "inputHash" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "calculationSnapshot" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'approved',
    "approvedById" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplacePriceApproval_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BlingPricePushBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL,
    "blingStoreId" TEXT NOT NULL,
    "blingStoreName" TEXT,
    "requestedById" TEXT,
    "status" "BlingPricePushBatchStatus" NOT NULL DEFAULT 'preview',
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "readyItems" INTEGER NOT NULL DEFAULT 0,
    "successItems" INTEGER NOT NULL DEFAULT 0,
    "failedItems" INTEGER NOT NULL DEFAULT 0,
    "previewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attemptedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlingPricePushBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BlingPricePushItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "parentProductReviewId" TEXT,
    "productReviewId" TEXT,
    "blingProductId" TEXT,
    "blingProductStoreId" TEXT,
    "oldPriceCents" INTEGER,
    "oldPromotionalPriceCents" INTEGER,
    "newPriceCents" INTEGER NOT NULL,
    "newPromotionalPriceCents" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "httpStatus" INTEGER,
    "errorMessage" TEXT,
    "previewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attemptedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlingPricePushItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProjectMarketplaceConfig_projectId_marketplace_key"
ON "ProjectMarketplaceConfig"("projectId", "marketplace");

CREATE INDEX "ProjectMarketplaceConfig_projectId_idx"
ON "ProjectMarketplaceConfig"("projectId");

CREATE UNIQUE INDEX "MarketplacePriceApproval_projectId_productReviewId_marketplace_key"
ON "MarketplacePriceApproval"("projectId", "productReviewId", "marketplace");

CREATE INDEX "MarketplacePriceApproval_projectId_marketplace_status_idx"
ON "MarketplacePriceApproval"("projectId", "marketplace", "status");

CREATE INDEX "MarketplacePriceApproval_pricingProductResultId_idx"
ON "MarketplacePriceApproval"("pricingProductResultId");

CREATE INDEX "MarketplacePriceApproval_pricingListingScenarioId_idx"
ON "MarketplacePriceApproval"("pricingListingScenarioId");

CREATE INDEX "MarketplacePriceApproval_approvedById_idx"
ON "MarketplacePriceApproval"("approvedById");

CREATE INDEX "BlingPricePushBatch_projectId_marketplace_status_idx"
ON "BlingPricePushBatch"("projectId", "marketplace", "status");

CREATE INDEX "BlingPricePushBatch_requestedById_idx"
ON "BlingPricePushBatch"("requestedById");

CREATE INDEX "BlingPricePushBatch_expiresAt_idx"
ON "BlingPricePushBatch"("expiresAt");

CREATE INDEX "BlingPricePushItem_batchId_status_idx"
ON "BlingPricePushItem"("batchId", "status");

CREATE INDEX "BlingPricePushItem_parentProductReviewId_idx"
ON "BlingPricePushItem"("parentProductReviewId");

CREATE INDEX "BlingPricePushItem_productReviewId_idx"
ON "BlingPricePushItem"("productReviewId");

ALTER TABLE "ProjectMarketplaceConfig"
ADD CONSTRAINT "ProjectMarketplaceConfig_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MarketplacePriceApproval"
ADD CONSTRAINT "MarketplacePriceApproval_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MarketplacePriceApproval"
ADD CONSTRAINT "MarketplacePriceApproval_productReviewId_fkey"
FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MarketplacePriceApproval"
ADD CONSTRAINT "MarketplacePriceApproval_pricingProductResultId_fkey"
FOREIGN KEY ("pricingProductResultId") REFERENCES "PricingProductResult"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MarketplacePriceApproval"
ADD CONSTRAINT "MarketplacePriceApproval_pricingListingScenarioId_fkey"
FOREIGN KEY ("pricingListingScenarioId") REFERENCES "PricingListingScenario"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MarketplacePriceApproval"
ADD CONSTRAINT "MarketplacePriceApproval_approvedById_fkey"
FOREIGN KEY ("approvedById") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BlingPricePushBatch"
ADD CONSTRAINT "BlingPricePushBatch_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BlingPricePushBatch"
ADD CONSTRAINT "BlingPricePushBatch_requestedById_fkey"
FOREIGN KEY ("requestedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BlingPricePushItem"
ADD CONSTRAINT "BlingPricePushItem_batchId_fkey"
FOREIGN KEY ("batchId") REFERENCES "BlingPricePushBatch"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BlingPricePushItem"
ADD CONSTRAINT "BlingPricePushItem_parentProductReviewId_fkey"
FOREIGN KEY ("parentProductReviewId") REFERENCES "ProductReview"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BlingPricePushItem"
ADD CONSTRAINT "BlingPricePushItem_productReviewId_fkey"
FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
