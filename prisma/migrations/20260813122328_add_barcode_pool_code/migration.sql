-- CreateTable
CREATE TABLE "BarcodePoolCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'available',
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importedBy" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3),
    "assignedProductReviewId" TEXT,
    "assignedProductSku" TEXT,
    "assignedProjectId" TEXT,
    "assignedProjectName" TEXT,
    "assignedByUserId" TEXT,
    "assignedByUserEmail" TEXT,

    CONSTRAINT "BarcodePoolCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BarcodePoolCode_code_key" ON "BarcodePoolCode"("code");

-- CreateIndex
CREATE INDEX "BarcodePoolCode_status_idx" ON "BarcodePoolCode"("status");

-- CreateIndex
CREATE INDEX "BarcodePoolCode_assignedProjectId_assignedAt_idx" ON "BarcodePoolCode"("assignedProjectId", "assignedAt");
