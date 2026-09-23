-- Aviso da trava de numero inventado na descricao (numerosSemFonte, lib/ai-copy.ts).
-- So ADICIONA uma coluna nula: nenhum dado existente muda ou e apagado.
ALTER TABLE "AiGeneration" ADD COLUMN "specWarning" TEXT;
