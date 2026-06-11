-- CreateTable
CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rowId" TEXT NOT NULL,
    "sku" TEXT,
    "originalName" TEXT NOT NULL,
    "normalizedName" TEXT,
    "gtin" TEXT,
    "brand" TEXT,
    "price" REAL,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MercadoLivreCandidate" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "price" REAL,
    "attributes" TEXT,
    "pictures" TEXT,
    "score" INTEGER,
    "confidenceLevel" TEXT,
    "flags" TEXT,
    "warnings" TEXT,
    "conflicts" TEXT,
    "matches" TEXT,
    "rawData" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MercadoLivreCandidate_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productReviewId" TEXT NOT NULL,
    "candidateId" TEXT,
    "decision" TEXT NOT NULL,
    "useTechnicalMl" TEXT NOT NULL,
    "useQuestionsMl" BOOLEAN NOT NULL DEFAULT false,
    "operatorNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'saved',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReviewDecision_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReviewDecision_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "MercadoLivreCandidate" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AiGeneration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productReviewId" TEXT NOT NULL,
    "decisionId" TEXT,
    "titleSeo" TEXT,
    "descriptionHtml" TEXT,
    "promptUsed" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ai_pending',
    "operatorInstruction" TEXT,
    "rawResponse" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AiGeneration_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AiGeneration_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "ReviewDecision" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExportStatus" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productReviewId" TEXT NOT NULL,
    "aiGenerationId" TEXT,
    "target" TEXT NOT NULL DEFAULT 'bling',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "response" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExportStatus_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExportStatus_aiGenerationId_fkey" FOREIGN KEY ("aiGenerationId") REFERENCES "AiGeneration" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WebhookLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productReviewId" TEXT,
    "type" TEXT NOT NULL,
    "url" TEXT,
    "direction" TEXT NOT NULL,
    "payload" TEXT,
    "response" TEXT,
    "status" TEXT NOT NULL,
    "statusCode" INTEGER,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebhookLog_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RankingResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "niche" TEXT NOT NULL,
    "results" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PricingAnalysis" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "query" TEXT NOT NULL,
    "summary" TEXT,
    "competitors" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_rowId_key" ON "ProductReview"("rowId");
