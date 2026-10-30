ALTER TABLE "ProductImage" ADD COLUMN "correctionHistory" TEXT, ADD COLUMN "generationId" TEXT;
CREATE TABLE "ProductImageRevision" (
 "id" TEXT NOT NULL, "productImageId" TEXT NOT NULL, "publicUrl" TEXT NOT NULL,
 "storagePath" TEXT, "refImageUrl" TEXT, "promptUsed" TEXT, "referenceUrls" TEXT,
 "correctionHistory" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductImageRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductImageRevision_productImageId_publicUrl_key" ON "ProductImageRevision"("productImageId", "publicUrl");
CREATE INDEX "ProductImageRevision_productImageId_createdAt_idx" ON "ProductImageRevision"("productImageId", "createdAt");
ALTER TABLE "ProductImageRevision" ADD CONSTRAINT "ProductImageRevision_productImageId_fkey" FOREIGN KEY ("productImageId") REFERENCES "ProductImage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
