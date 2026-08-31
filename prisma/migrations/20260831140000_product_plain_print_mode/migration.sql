-- Modo "sem estampa": peca com estampa de marca licenciada (Minnie, Snoopy,
-- Simpsons) que a IA recusa desenhar. Com o modo ligado a IA gera a mesma peca
-- com a area da estampa lisa. Default false: produto existente nao muda.
ALTER TABLE "ProductReview" ADD COLUMN "plainPrintMode" BOOLEAN NOT NULL DEFAULT false;
