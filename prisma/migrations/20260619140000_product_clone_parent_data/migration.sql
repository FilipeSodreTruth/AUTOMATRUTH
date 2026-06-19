-- Toggle "Clonar dados do pai" (export Bling) por produto pai com variacoes.
ALTER TABLE "ProductReview" ADD COLUMN "cloneParentData" BOOLEAN NOT NULL DEFAULT false;
