-- Portao de geracao de imagens: o robo so gera depois que o usuario confirma as
-- fotos de referencia. Default false.
ALTER TABLE "ProductReview" ADD COLUMN "imageGenApproved" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: produtos que JA tem imagens geradas continuam liberados (nao pausa o
-- que ja estava em andamento/concluido).
UPDATE "ProductReview"
SET "imageGenApproved" = true
WHERE "id" IN (SELECT DISTINCT "productReviewId" FROM "ProductImage");
