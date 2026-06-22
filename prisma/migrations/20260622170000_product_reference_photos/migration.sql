-- Fotos do anuncio escolhidas pelo usuario para a IA usar de referencia (JSON
-- array de URLs). Null/vazio = usar todas.
ALTER TABLE "ProductReview" ADD COLUMN "referencePhotoUrls" TEXT;
