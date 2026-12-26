-- CreateTable
CREATE TABLE "BlingPricePlan" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL,
    "snapshot" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'preview',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlingPricePlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BlingPricePlan_projectId_productId_marketplace_status_idx" ON "BlingPricePlan"("projectId", "productId", "marketplace", "status");

-- CreateIndex
CREATE INDEX "BlingPricePlan_expiresAt_idx" ON "BlingPricePlan"("expiresAt");

-- AddForeignKey
ALTER TABLE "BlingPricePlan" ADD CONSTRAINT "BlingPricePlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Uma confirmação em andamento ou sem resposta bloqueia nova gravação nessa família e canal.
CREATE UNIQUE INDEX "BlingPricePlan_open_key" ON "BlingPricePlan"("projectId","productId","marketplace")
WHERE "status" IN ('processing', 'uncertain');
