-- AlterTable
ALTER TABLE "ProductReview" ADD COLUMN     "categoryId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "baseOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requiresFullImageSet" BOOLEAN NOT NULL DEFAULT true;

-- Backfill: set requiresFullImageSet = false for projects that already existed
UPDATE "Project" SET "requiresFullImageSet" = false;

-- CreateTable
CREATE TABLE "ProductCategory" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "needsExtraPhotos" BOOLEAN NOT NULL DEFAULT true,
    "referencePhoto1Url" TEXT,
    "referencePhoto2Url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductCategory_projectId_name_key" ON "ProductCategory"("projectId", "name");

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ProductCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
