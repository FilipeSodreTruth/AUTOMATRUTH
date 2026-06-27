-- Status persistente de exportacao pro Bling por produto: quando foi exportado,
-- o id no Bling e se foi criado/atualizado. Aplica sozinha (ALTER TABLE ADD COLUMN).
ALTER TABLE "ProductReview" ADD COLUMN "blingExportedAt" TIMESTAMP(3);
ALTER TABLE "ProductReview" ADD COLUMN "blingProductId" TEXT;
ALTER TABLE "ProductReview" ADD COLUMN "blingExportAction" TEXT;
