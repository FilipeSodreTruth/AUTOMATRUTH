-- Proveniencia aditiva: um mesmo anuncio pode aparecer em varias consultas.
-- A coluna queryId legada permanece para compatibilidade e e copiada para o join.
CREATE TABLE "SourcingComparableQuery" (
    "comparableId" TEXT NOT NULL,
    "queryId" TEXT NOT NULL,
    "firstCapturedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourcingComparableQuery_pkey" PRIMARY KEY ("comparableId", "queryId")
);

CREATE INDEX "SourcingComparableQuery_queryId_idx"
ON "SourcingComparableQuery"("queryId");

ALTER TABLE "SourcingComparableQuery"
ADD CONSTRAINT "SourcingComparableQuery_comparableId_fkey"
FOREIGN KEY ("comparableId") REFERENCES "SourcingComparable"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SourcingComparableQuery"
ADD CONSTRAINT "SourcingComparableQuery_queryId_fkey"
FOREIGN KEY ("queryId") REFERENCES "SourcingResearchQuery"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "SourcingComparableQuery" ("comparableId", "queryId", "firstCapturedAt")
SELECT "id", "queryId", "capturedAt"
FROM "SourcingComparable"
WHERE "queryId" IS NOT NULL
ON CONFLICT ("comparableId", "queryId") DO NOTHING;
