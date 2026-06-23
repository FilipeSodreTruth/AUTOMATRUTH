-- Gerar imagens com IA a partir das fotos PROPRIAS do usuario (referencia), nao
-- so do anuncio. aiReferenceImages = JSON array de URLs; aiReferenceSource = "own".
ALTER TABLE "ProductReview" ADD COLUMN "aiReferenceImages" TEXT;
ALTER TABLE "ProductReview" ADD COLUMN "aiReferenceSource" TEXT;
