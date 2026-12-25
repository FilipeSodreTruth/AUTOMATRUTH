ALTER TABLE "Project" ADD COLUMN "reviewStage" TEXT, ADD COLUMN "reviewStageAt" TIMESTAMP(3);

CREATE TABLE "ReviewNote" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "photoUrl" TEXT,
    "text" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    CONSTRAINT "ReviewNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReviewNote_projectId_resolvedAt_idx" ON "ReviewNote"("projectId", "resolvedAt");
CREATE INDEX "ReviewNote_productReviewId_idx" ON "ReviewNote"("productReviewId");
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sem policy de proposito: so o app (dono da tabela) le; a Data API do Supabase fica de fora.
ALTER TABLE "ReviewNote" ENABLE ROW LEVEL SECURITY;
