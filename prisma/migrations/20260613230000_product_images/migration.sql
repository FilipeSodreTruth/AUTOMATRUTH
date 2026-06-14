-- CreateTable
CREATE TABLE "ProductImage" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending_review',
    "storagePath" TEXT,
    "publicUrl" TEXT,
    "refImageUrl" TEXT,
    "promptUsed" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductImage_productReviewId_idx" ON "ProductImage"("productReviewId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductImage_productReviewId_slot_key" ON "ProductImage"("productReviewId", "slot");

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
