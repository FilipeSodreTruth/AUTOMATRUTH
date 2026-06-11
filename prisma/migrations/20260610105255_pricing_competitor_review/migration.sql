-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PricingCompetitor" (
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
    "isValidForPricing" BOOLEAN NOT NULL DEFAULT true,
    "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
    "suspectReason" TEXT,
    "operatorNote" TEXT,
    "reviewedAt" DATETIME,
    "rawData" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PricingCompetitor_pricingProductResultId_fkey" FOREIGN KEY ("pricingProductResultId") REFERENCES "PricingProductResult" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_PricingCompetitor" ("createdAt", "freeShipping", "id", "imageUrl", "listingTypeId", "mlItemId", "permalink", "price", "pricingProductResultId", "rawData", "sellerId", "title") SELECT "createdAt", "freeShipping", "id", "imageUrl", "listingTypeId", "mlItemId", "permalink", "price", "pricingProductResultId", "rawData", "sellerId", "title" FROM "PricingCompetitor";
DROP TABLE "PricingCompetitor";
ALTER TABLE "new_PricingCompetitor" RENAME TO "PricingCompetitor";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
