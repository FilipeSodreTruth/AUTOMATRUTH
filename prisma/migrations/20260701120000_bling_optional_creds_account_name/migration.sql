ALTER TABLE "ProjectBlingApp" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "ProjectBlingApp" ALTER COLUMN "clientSecret" DROP NOT NULL;
ALTER TABLE "ProjectBlingApp" ADD COLUMN "accountName" TEXT;
