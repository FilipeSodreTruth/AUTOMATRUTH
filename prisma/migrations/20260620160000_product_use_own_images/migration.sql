-- Modo "Ja tenho minhas fotos" (pular IA) ligado, mesmo antes de subir as fotos.
ALTER TABLE "ProductReview" ADD COLUMN "useOwnImages" BOOLEAN NOT NULL DEFAULT false;
