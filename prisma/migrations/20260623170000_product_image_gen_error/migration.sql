-- Motivo de a IA nao gerar (ex.: bloqueio de politica de conteudo da OpenAI em
-- produto licenciado). Sinaliza "use suas proprias fotos".
ALTER TABLE "ProductReview" ADD COLUMN "imageGenError" TEXT;
