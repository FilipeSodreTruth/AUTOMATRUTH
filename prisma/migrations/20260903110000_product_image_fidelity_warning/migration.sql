-- Aviso de checagem automatica de fidelidade (so 4-ambientada, IA de visao
-- comparando com a foto de referencia). Nao bloqueia nada, so alerta o revisor.
ALTER TABLE "ProductImage" ADD COLUMN "fidelityWarning" TEXT;
