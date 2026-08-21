-- AlterTable
ALTER TABLE "ProductReview" ADD COLUMN     "manualReferenceMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manualReferencePhoto1Url" TEXT,
ADD COLUMN     "manualReferencePhoto2Url" TEXT;
