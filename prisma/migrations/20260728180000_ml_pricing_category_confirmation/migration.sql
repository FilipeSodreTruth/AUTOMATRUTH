ALTER TABLE "PricingProductResult"
ADD COLUMN "categoryStatus" TEXT NOT NULL DEFAULT 'suggested',
ADD COLUMN "categorySuggestions" TEXT,
ADD COLUMN "categoryConfirmedAt" TIMESTAMP(3),
ADD COLUMN "categoryRevision" INTEGER NOT NULL DEFAULT 0;
