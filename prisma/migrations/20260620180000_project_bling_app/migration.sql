-- App Bling proprio por projeto (clientId/secret + tokens OAuth).
CREATE TABLE "ProjectBlingApp" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientSecret" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectBlingApp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectBlingApp_projectId_key" ON "ProjectBlingApp"("projectId");
ALTER TABLE "ProjectBlingApp" ADD CONSTRAINT "ProjectBlingApp_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
