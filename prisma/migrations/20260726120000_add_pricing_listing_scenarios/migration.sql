ALTER TABLE "ProductReview" ADD COLUMN "pricingListingTypeId" TEXT;

CREATE TABLE "PricingListingScenario" (
    "id" TEXT NOT NULL,
    "pricingProductResultId" TEXT NOT NULL,
    "listingTypeId" TEXT NOT NULL,
    "suggestedPrice" DOUBLE PRECISION,
    "marketplaceFeePercent" DOUBLE PRECISION,
    "marketplaceFeeAmount" DOUBLE PRECISION,
    "fixedFeeAmount" DOUBLE PRECISION,
    "shippingCostAmount" DOUBLE PRECISION,
    "taxAmount" DOUBLE PRECISION,
    "extraFeeAmount" DOUBLE PRECISION,
    "netReceivable" DOUBLE PRECISION,
    "netProfit" DOUBLE PRECISION,
    "netMarginPercent" DOUBLE PRECISION,
    "logisticType" TEXT,
    "shippingMode" TEXT,
    "buyerShippingStatus" TEXT,
    "quoteConfidence" TEXT NOT NULL,
    "missingContext" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingListingScenario_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PricingListingScenario_pricingProductResultId_listingTypeId_key"
ON "PricingListingScenario"("pricingProductResultId", "listingTypeId");

CREATE INDEX "PricingListingScenario_pricingProductResultId_idx"
ON "PricingListingScenario"("pricingProductResultId");

ALTER TABLE "PricingListingScenario" ADD CONSTRAINT "PricingListingScenario_pricingProductResultId_fkey"
FOREIGN KEY ("pricingProductResultId") REFERENCES "PricingProductResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;
