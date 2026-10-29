CREATE TABLE "ProjectBlingMcpConnection" (
 "projectId" TEXT NOT NULL,
 "credentials" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 0,
 "lockToken" TEXT,
 "lockExpiresAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ProjectBlingMcpConnection_pkey" PRIMARY KEY ("projectId"),
 CONSTRAINT "ProjectBlingMcpConnection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
