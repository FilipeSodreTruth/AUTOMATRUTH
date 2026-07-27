ALTER TABLE "PricingRun"
ADD COLUMN "sellerReputation" TEXT;

ALTER TABLE "PricingListingScenario"
ADD COLUMN "sellerReputation" TEXT,
ADD COLUMN "mandatoryFreeShipping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "quoteSource" TEXT,
ADD COLUMN "quotedAt" TIMESTAMP(3),
ADD COLUMN "billableWeightG" DOUBLE PRECISION,
ADD COLUMN "shippingDiscountRate" DOUBLE PRECISION,
ADD COLUMN "shippingDiscountType" TEXT,
ADD COLUMN "shippingPromotedAmount" DOUBLE PRECISION,
ADD COLUMN "quoteMetadata" TEXT;

UPDATE "PricingListingScenario"
SET "buyerShippingStatus" = 'unknown'
WHERE "buyerShippingStatus" IS NULL;

ALTER TABLE "PricingListingScenario"
ALTER COLUMN "buyerShippingStatus" SET DEFAULT 'unknown',
ALTER COLUMN "buyerShippingStatus" SET NOT NULL;

DROP INDEX "PricingListingScenario_pricingProductResultId_listingTypeId_key";

CREATE UNIQUE INDEX "PricingListingScenario_result_listing_shipping_key"
ON "PricingListingScenario"(
  "pricingProductResultId",
  "listingTypeId",
  "buyerShippingStatus"
);
