-- Email da conta OpenAI que PAGA por este time. Serve pra responder, quando o
-- painel de times mostra "sem credito": qual conta eu preciso recarregar?
-- Antes essa relacao so existia na cabeca de quem configurou as envs.
--
-- Nullable e sem backfill: time cadastrado antes disto fica sem email ate o admin
-- preencher em /settings. Nenhum dado existente e alterado. NAO guarda a chave -
-- essa continua so no nome da env (Team.keyEnvVar), nunca no banco.
ALTER TABLE "Team" ADD COLUMN IF NOT EXISTS "billingEmail" TEXT;
