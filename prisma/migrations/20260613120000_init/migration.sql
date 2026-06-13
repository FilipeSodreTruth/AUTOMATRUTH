-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'operador',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "userId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'paste',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "prohibited" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportRecord" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "userId" TEXT,
    "productCount" INTEGER NOT NULL DEFAULT 0,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "rowId" TEXT NOT NULL,
    "sku" TEXT,
    "originalName" TEXT NOT NULL,
    "normalizedName" TEXT,
    "gtin" TEXT,
    "brand" TEXT,
    "price" DOUBLE PRECISION,
    "stock" INTEGER,
    "ncm" TEXT,
    "productType" TEXT,
    "relationType" TEXT,
    "parentSku" TEXT,
    "rawSpreadsheetData" TEXT,
    "linkParse" TEXT,
    "scoreChosen" INTEGER,
    "confidenceLevel" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending_review',
    "prohibitedMarketplaces" TEXT,
    "prohibitedReason" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MercadoLivreCandidate" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "mlProductId" TEXT,
    "mlItemId" TEXT,
    "title" TEXT,
    "name" TEXT,
    "permalink" TEXT,
    "imageUrl" TEXT,
    "categoryId" TEXT,
    "categoryName" TEXT,
    "domainId" TEXT,
    "domainName" TEXT,
    "brand" TEXT,
    "gtin" TEXT,
    "price" DOUBLE PRECISION,
    "attributes" TEXT,
    "pictures" TEXT,
    "score" INTEGER,
    "confidenceLevel" TEXT,
    "flags" TEXT,
    "warnings" TEXT,
    "conflicts" TEXT,
    "matches" TEXT,
    "rawData" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MercadoLivreCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewDecision" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "candidateId" TEXT,
    "decision" TEXT NOT NULL,
    "useTechnicalMl" TEXT NOT NULL,
    "useQuestionsMl" BOOLEAN NOT NULL DEFAULT false,
    "operatorNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'saved',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiGeneration" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "decisionId" TEXT,
    "titleSeo" TEXT,
    "descriptionHtml" TEXT,
    "promptUsed" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ai_pending',
    "operatorInstruction" TEXT,
    "rawResponse" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportStatus" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "aiGenerationId" TEXT,
    "target" TEXT NOT NULL DEFAULT 'bling',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "response" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExportStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookLog" (
    "id" TEXT NOT NULL,
    "productReviewId" TEXT,
    "type" TEXT NOT NULL,
    "url" TEXT,
    "direction" TEXT NOT NULL,
    "payload" TEXT,
    "response" TEXT,
    "status" TEXT NOT NULL,
    "statusCode" INTEGER,
    "error" TEXT,
    "userId" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankingResult" (
    "id" TEXT NOT NULL,
    "niche" TEXT NOT NULL,
    "results" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankingResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingAnalysis" (
    "id" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "summary" TEXT,
    "competitors" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingRun" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "userId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "okRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingProductResult" (
    "id" TEXT NOT NULL,
    "pricingRunId" TEXT NOT NULL,
    "rowNumber" INTEGER,
    "sku" TEXT,
    "productName" TEXT NOT NULL,
    "categoryId" TEXT,
    "categoryName" TEXT,
    "catalogProductId" TEXT,
    "cost" DOUBLE PRECISION,
    "currentPrice" DOUBLE PRECISION,
    "suggestedPrice" DOUBLE PRECISION,
    "competitorAverage" DOUBLE PRECISION,
    "competitorMin" DOUBLE PRECISION,
    "competitorMax" DOUBLE PRECISION,
    "competitorCount" INTEGER NOT NULL DEFAULT 0,
    "marketplaceFeePercent" DOUBLE PRECISION,
    "marketplaceFeeAmount" DOUBLE PRECISION,
    "fixedFeeAmount" DOUBLE PRECISION,
    "shippingCostAmount" DOUBLE PRECISION,
    "taxPercent" DOUBLE PRECISION,
    "extraFixedFee" DOUBLE PRECISION,
    "extraPercent" DOUBLE PRECISION,
    "desiredMarginPercent" DOUBLE PRECISION,
    "differenceAmount" DOUBLE PRECISION,
    "differencePercent" DOUBLE PRECISION,
    "competitivenessStatus" TEXT,
    "listingTypeId" TEXT,
    "rawInput" TEXT,
    "rawMarketplaceFee" TEXT,
    "error" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingProductResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingCompetitor" (
    "id" TEXT NOT NULL,
    "pricingProductResultId" TEXT NOT NULL,
    "mlItemId" TEXT,
    "sellerId" TEXT,
    "title" TEXT,
    "price" DOUBLE PRECISION,
    "permalink" TEXT,
    "imageUrl" TEXT,
    "freeShipping" BOOLEAN NOT NULL DEFAULT false,
    "listingTypeId" TEXT,
    "isValidForPricing" BOOLEAN NOT NULL DEFAULT true,
    "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
    "suspectReason" TEXT,
    "operatorNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rawData" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingCompetitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlCredential" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scope" TEXT,
    "mlUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MlCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackedProduct" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sku" TEXT,
    "productName" TEXT NOT NULL,
    "gtin" TEXT,
    "catalogProductId" TEXT,
    "categoryId" TEXT,
    "matchSource" TEXT,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackedProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceSnapshot" (
    "id" TEXT NOT NULL,
    "trackedProductId" TEXT NOT NULL,
    "mlItemId" TEXT,
    "sellerId" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "listingTypeId" TEXT,
    "freeShipping" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'catalog_items',
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "mlLookupWebhookUrl" TEXT,
    "decisionWebhookUrl" TEXT,
    "generateAiWebhookUrl" TEXT,
    "exportWebhookUrl" TEXT,
    "rankingWebhookUrl" TEXT,
    "pricingWebhookUrl" TEXT,
    "minTitleChars" INTEGER NOT NULL DEFAULT 55,
    "maxTitleChars" INTEGER NOT NULL DEFAULT 60,
    "highScoreMin" INTEGER NOT NULL DEFAULT 85,
    "mediumScoreMin" INTEGER NOT NULL DEFAULT 65,
    "defaultExportTarget" TEXT NOT NULL DEFAULT 'bling',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_rowId_key" ON "ProductReview"("rowId");

-- CreateIndex
CREATE UNIQUE INDEX "TrackedProduct_key_key" ON "TrackedProduct"("key");

-- CreateIndex
CREATE INDEX "PriceSnapshot_trackedProductId_capturedAt_idx" ON "PriceSnapshot"("trackedProductId", "capturedAt");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRecord" ADD CONSTRAINT "ExportRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportRecord" ADD CONSTRAINT "ExportRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MercadoLivreCandidate" ADD CONSTRAINT "MercadoLivreCandidate_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "MercadoLivreCandidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiGeneration" ADD CONSTRAINT "AiGeneration_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiGeneration" ADD CONSTRAINT "AiGeneration_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "ReviewDecision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportStatus" ADD CONSTRAINT "ExportStatus_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportStatus" ADD CONSTRAINT "ExportStatus_aiGenerationId_fkey" FOREIGN KEY ("aiGenerationId") REFERENCES "AiGeneration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookLog" ADD CONSTRAINT "WebhookLog_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingProductResult" ADD CONSTRAINT "PricingProductResult_pricingRunId_fkey" FOREIGN KEY ("pricingRunId") REFERENCES "PricingRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingCompetitor" ADD CONSTRAINT "PricingCompetitor_pricingProductResultId_fkey" FOREIGN KEY ("pricingProductResultId") REFERENCES "PricingProductResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceSnapshot" ADD CONSTRAINT "PriceSnapshot_trackedProductId_fkey" FOREIGN KEY ("trackedProductId") REFERENCES "TrackedProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

