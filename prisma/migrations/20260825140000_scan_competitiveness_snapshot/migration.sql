-- Ultimo veredito de competitividade calculado para a rodada, em JSON.
-- Fica no batch porque e um retrato do CONJUNTO (parametros + todos os produtos
-- + resumo): quem abre a tela ve o que o colega calculou, sem refazer 162
-- cotacoes oficiais.
ALTER TABLE "SourcingBatch" ADD COLUMN IF NOT EXISTS "competitivenessJson" TEXT;
