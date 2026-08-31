-- Recusas de politica consecutivas. O filtro da IA e probabilistico, entao a
-- primeira recusa passa a apenas RE-TENTAR igual; o contorno (sem estampa /
-- cena neutra / sem modelo) so entra na segunda recusa seguida.
ALTER TABLE "ProductReview" ADD COLUMN "blockRetryCount" INTEGER NOT NULL DEFAULT 0;
