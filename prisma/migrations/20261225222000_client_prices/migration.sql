-- CreateTable
CREATE TABLE "PortalPriceDecision" (
    "id" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalPriceDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PortalPriceDecision_approvalId_version_key" ON "PortalPriceDecision"("approvalId", "version");

-- AddForeignKey
ALTER TABLE "PortalPriceDecision" ADD CONSTRAINT "PortalPriceDecision_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "MarketplacePriceApproval"("id") ON DELETE CASCADE ON UPDATE CASCADE;
