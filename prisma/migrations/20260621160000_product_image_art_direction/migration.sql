-- Direcao de arte das imagens: brief visual gerado pelo "diretor de arte" (1
-- chamada de IA), persistido para as 4 imagens compartilharem a mesma identidade.
ALTER TABLE "ProductReview" ADD COLUMN "imageArtDirection" TEXT;
ALTER TABLE "ProductReview" ADD COLUMN "imageArtDirectionAt" TIMESTAMP(3);
