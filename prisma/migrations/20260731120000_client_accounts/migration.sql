CREATE TABLE "ClientAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClientAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreditGrant" (
    "id" TEXT NOT NULL,
    "clientAccountId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "accessDays" INTEGER NOT NULL,
    "amountBrl" DOUBLE PRECISION,
    "grantedByEmail" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditGrant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CreditGrant_clientAccountId_fkey" FOREIGN KEY ("clientAccountId")
      REFERENCES "ClientAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CreditGrant_clientAccountId_createdAt_idx"
  ON "CreditGrant"("clientAccountId", "createdAt");

CREATE TABLE "CreditConsumption" (
    "id" TEXT NOT NULL,
    "clientAccountId" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "productName" TEXT,
    "projectId" TEXT,
    "projectName" TEXT,
    "userEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditConsumption_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreditConsumption_productReviewId_key"
  ON "CreditConsumption"("productReviewId");
CREATE INDEX "CreditConsumption_clientAccountId_createdAt_idx"
  ON "CreditConsumption"("clientAccountId", "createdAt");

ALTER TABLE "User" ADD COLUMN "clientAccountId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_clientAccountId_fkey"
  FOREIGN KEY ("clientAccountId") REFERENCES "ClientAccount"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
