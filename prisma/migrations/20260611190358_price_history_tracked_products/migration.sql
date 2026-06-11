-- CreateTable
CREATE TABLE "TrackedProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "sku" TEXT,
    "productName" TEXT NOT NULL,
    "gtin" TEXT,
    "catalogProductId" TEXT,
    "categoryId" TEXT,
    "matchSource" TEXT,
    "lastVerifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PriceSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trackedProductId" TEXT NOT NULL,
    "mlItemId" TEXT,
    "sellerId" TEXT,
    "price" REAL NOT NULL,
    "listingTypeId" TEXT,
    "freeShipping" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'catalog_items',
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceSnapshot_trackedProductId_fkey" FOREIGN KEY ("trackedProductId") REFERENCES "TrackedProduct" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TrackedProduct_key_key" ON "TrackedProduct"("key");

-- CreateIndex
CREATE INDEX "PriceSnapshot_trackedProductId_capturedAt_idx" ON "PriceSnapshot"("trackedProductId", "capturedAt");
