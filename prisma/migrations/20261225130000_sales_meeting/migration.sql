-- CreateTable
CREATE TABLE "SalesMeeting" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesMeeting_teamId_createdAt_idx" ON "SalesMeeting"("teamId", "createdAt");

-- CreateIndex
CREATE INDEX "SalesMeeting_authorId_idx" ON "SalesMeeting"("authorId");

-- AddForeignKey
ALTER TABLE "SalesMeeting" ADD CONSTRAINT "SalesMeeting_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesMeeting" ADD CONSTRAINT "SalesMeeting_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SalesMeeting" ENABLE ROW LEVEL SECURITY;
