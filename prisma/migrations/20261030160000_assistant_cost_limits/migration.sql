CREATE TABLE "AssistantBudgetPolicy" (
 "id" TEXT NOT NULL, "dailyMessagesPerUser" INTEGER NOT NULL DEFAULT 100,
 "dailyProjectUsd" DECIMAL(18,9) NOT NULL DEFAULT 5, "maxTurnUsd" DECIMAL(18,9) NOT NULL DEFAULT 0.25,
 "minIntervalSeconds" INTEGER NOT NULL DEFAULT 5, "maxConcurrentTurns" INTEGER NOT NULL DEFAULT 3,
 "paused" BOOLEAN NOT NULL DEFAULT false, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "AssistantBudgetPolicy_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AssistantTurnLog" (
 "id" TEXT NOT NULL, "projectId" TEXT NOT NULL, "projectName" TEXT NOT NULL,
 "userId" TEXT NOT NULL, "userName" TEXT, "userEmail" TEXT NOT NULL,
 "conversationId" TEXT NOT NULL, "requestId" TEXT NOT NULL, "model" TEXT NOT NULL,
 "day" TEXT NOT NULL, "state" TEXT NOT NULL DEFAULT 'running', "failureCode" TEXT,
 "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "finishedAt" TIMESTAMP(3), "durationMs" INTEGER,
 CONSTRAINT "AssistantTurnLog_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AssistantModelCall" (
 "id" TEXT NOT NULL, "turnId" TEXT NOT NULL, "projectId" TEXT NOT NULL, "userId" TEXT NOT NULL,
 "day" TEXT NOT NULL, "stage" TEXT NOT NULL, "requestedModel" TEXT NOT NULL,
 "returnedModel" TEXT, "generationId" TEXT, "provider" TEXT, "state" TEXT NOT NULL DEFAULT 'reserved',
 "reservedUsd" DECIMAL(18,9) NOT NULL, "costUsd" DECIMAL(18,9), "heldUsd" DECIMAL(18,9) NOT NULL,
 "promptTokens" INTEGER, "completionTokens" INTEGER, "reasoningTokens" INTEGER, "cachedTokens" INTEGER,
 "httpStatus" INTEGER, "failureCode" TEXT, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "finishedAt" TIMESTAMP(3), "durationMs" INTEGER,
 CONSTRAINT "AssistantModelCall_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "AssistantModelCall_turnId_fkey" FOREIGN KEY ("turnId") REFERENCES "AssistantTurnLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AssistantTurnLog_userId_day_idx" ON "AssistantTurnLog"("userId","day");
CREATE INDEX "AssistantTurnLog_projectId_startedAt_idx" ON "AssistantTurnLog"("projectId","startedAt");
CREATE INDEX "AssistantTurnLog_conversationId_requestId_idx" ON "AssistantTurnLog"("conversationId","requestId");
CREATE INDEX "AssistantModelCall_projectId_day_idx" ON "AssistantModelCall"("projectId","day");
CREATE INDEX "AssistantModelCall_turnId_idx" ON "AssistantModelCall"("turnId");
CREATE INDEX "AssistantModelCall_startedAt_idx" ON "AssistantModelCall"("startedAt");
