-- CreateTable
CREATE TABLE "PricingRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "okRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PricingProductResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pricingRunId" TEXT NOT NULL,
    "rowNumber" INTEGER,
    "sku" TEXT,
    "productName" TEXT NOT NULL,
    "categoryId" TEXT,
    "categoryName" TEXT,
    "catalogProductId" TEXT,
    "cost" REAL,
    "currentPrice" REAL,
    "suggestedPrice" REAL,
    "competitorAverage" REAL,
    "competitorMin" REAL,
    "competitorMax" REAL,
    "competitorCount" INTEGER NOT NULL DEFAULT 0,
    "marketplaceFeePercent" REAL,
    "marketplaceFeeAmount" REAL,
    "fixedFeeAmount" REAL,
    "taxPercent" REAL,
    "extraFixedFee" REAL,
    "extraPercent" REAL,
    "desiredMarginPercent" REAL,
    "differenceAmount" REAL,
    "differencePercent" REAL,
    "competitivenessStatus" TEXT,
    "listingTypeId" TEXT,
    "rawInput" TEXT,
    "rawMarketplaceFee" TEXT,
    "error" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PricingProductResult_pricingRunId_fkey" FOREIGN KEY ("pricingRunId") REFERENCES "PricingRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PricingCompetitor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pricingProductResultId" TEXT NOT NULL,
    "mlItemId" TEXT,
    "sellerId" TEXT,
    "title" TEXT,
    "price" REAL,
    "permalink" TEXT,
    "imageUrl" TEXT,
    "freeShipping" BOOLEAN NOT NULL DEFAULT false,
    "listingTypeId" TEXT,
    "rawData" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PricingCompetitor_pricingProductResultId_fkey" FOREIGN KEY ("pricingProductResultId") REFERENCES "PricingProductResult" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
