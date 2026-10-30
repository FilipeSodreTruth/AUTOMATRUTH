CREATE TABLE "ProjectBlingReadonlyConnection" (
 "projectId" TEXT NOT NULL,
 "credentials" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 0,
 "lockToken" TEXT,
 "lockExpiresAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ProjectBlingReadonlyConnection_pkey" PRIMARY KEY ("projectId")
);
ALTER TABLE "ProjectBlingReadonlyConnection" ADD CONSTRAINT "ProjectBlingReadonlyConnection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
