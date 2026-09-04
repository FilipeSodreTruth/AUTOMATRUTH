-- Email real da conta Codex/ChatGPT que gerou esta imagem (por imagem, nao so
-- o ultimo snapshot por conta) - permite responder "qual conta usada" por
-- projeto/pessoa no painel de uso, sem cruzar horario com CodexUsage.
ALTER TABLE "ProductImage" ADD COLUMN "codexAccountEmail" TEXT;
