-- Conjunto de imagens por projeto. Default "padrao" = comportamento atual.
ALTER TABLE "Project" ADD COLUMN "imageSet" TEXT NOT NULL DEFAULT 'padrao';
