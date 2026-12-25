-- CreateTable
CREATE TABLE "ProjectPortal" (
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "blockedUntil" TIMESTAMP(3),

    CONSTRAINT "ProjectPortal_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPortal_key_key" ON "ProjectPortal"("key");

-- AddForeignKey
ALTER TABLE "ProjectPortal" ADD CONSTRAINT "ProjectPortal_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
