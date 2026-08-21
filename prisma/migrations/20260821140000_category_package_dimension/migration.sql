-- Peso e dimensao tipicos da embalagem por categoria do Mercado Livre.
-- Usado para estimar frete de produto que ainda nao existe no catalogo do
-- cliente (varredura de mercado). `source` distingue estimativa de IA de medicao
-- manual - a tela mostra a diferenca junto do veredito.
CREATE TABLE "CategoryPackageDimension" (
    "categoryId" TEXT NOT NULL,
    "categoryName" TEXT,
    "weightG" INTEGER NOT NULL,
    "heightCm" DOUBLE PRECISION NOT NULL,
    "widthCm" DOUBLE PRECISION NOT NULL,
    "lengthCm" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ia',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryPackageDimension_pkey" PRIMARY KEY ("categoryId")
);
