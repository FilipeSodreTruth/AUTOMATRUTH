-- App Olist (Tiny v3) por projeto: credenciais sempre do cliente (sem app da
-- empresa) + tokens OAuth. refreshTokenExpiresAt marca quando a conexao morre
-- (refresh do Keycloak expira em ~1 dia).
CREATE TABLE "ProjectOlistApp" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "clientId" TEXT,
    "clientSecret" TEXT,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "accountName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectOlistApp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectOlistApp_projectId_key" ON "ProjectOlistApp"("projectId");
ALTER TABLE "ProjectOlistApp" ADD CONSTRAINT "ProjectOlistApp_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Status persistente de exportacao pro Olist por produto (espelha o do Bling).
ALTER TABLE "ProductReview" ADD COLUMN "olistExportedAt" TIMESTAMP(3);
ALTER TABLE "ProductReview" ADD COLUMN "olistProductId" TEXT;
ALTER TABLE "ProductReview" ADD COLUMN "olistExportAction" TEXT;
