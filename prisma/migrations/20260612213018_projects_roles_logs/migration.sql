-- AlterTable
ALTER TABLE "PricingRun" ADD COLUMN "userId" TEXT;

-- AlterTable
ALTER TABLE "WebhookLog" ADD COLUMN "projectId" TEXT;
ALTER TABLE "WebhookLog" ADD COLUMN "userId" TEXT;

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT NOT NULL,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "userId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'paste',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "prohibited" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportBatch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ImportBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExportRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "userId" TEXT,
    "productCount" INTEGER NOT NULL DEFAULT 0,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExportRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ExportRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ProductReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rowId" TEXT NOT NULL,
    "sku" TEXT,
    "originalName" TEXT NOT NULL,
    "normalizedName" TEXT,
    "gtin" TEXT,
    "brand" TEXT,
    "price" REAL,
    "stock" INTEGER,
    "ncm" TEXT,
    "productType" TEXT,
    "relationType" TEXT,
    "parentSku" TEXT,
    "rawSpreadsheetData" TEXT,
    "linkParse" TEXT,
    "scoreChosen" INTEGER,
    "confidenceLevel" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending_review',
    "prohibitedMarketplaces" TEXT,
    "prohibitedReason" TEXT,
    "projectId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProductReview_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ProductReview" ("brand", "confidenceLevel", "createdAt", "gtin", "id", "linkParse", "ncm", "normalizedName", "originalName", "parentSku", "price", "productType", "prohibitedMarketplaces", "prohibitedReason", "rawSpreadsheetData", "relationType", "rowId", "scoreChosen", "sku", "status", "stock", "updatedAt") SELECT "brand", "confidenceLevel", "createdAt", "gtin", "id", "linkParse", "ncm", "normalizedName", "originalName", "parentSku", "price", "productType", "prohibitedMarketplaces", "prohibitedReason", "rawSpreadsheetData", "relationType", "rowId", "scoreChosen", "sku", "status", "stock", "updatedAt" FROM "ProductReview";
DROP TABLE "ProductReview";
ALTER TABLE "new_ProductReview" RENAME TO "ProductReview";
CREATE UNIQUE INDEX "ProductReview_rowId_key" ON "ProductReview"("rowId");
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'operador',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_User" ("createdAt", "email", "id", "name", "passwordHash") SELECT "createdAt", "email", "id", "name", "passwordHash" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
