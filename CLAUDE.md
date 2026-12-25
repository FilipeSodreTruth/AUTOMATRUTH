# AutomaTruth

App interno (Next.js, Prisma, Postgres) que transforma planilhas de produtos em anúncios do Mercado Livre e exporta para o Bling ou o Olist.

- Pronto = `npx tsc --noEmit && npm test`. As convenções do repo são testes (`tests/convencoes.test.ts`), e a mensagem da falha diz o que fazer.
- O `.env` local pode apontar para o banco de PRODUÇÃO: só leitura. Migration nova é um arquivo SQL escrito sem tocar no banco (`npx prisma migrate diff`); o dono aplica antes do deploy.
- Mudança que o operador percebe na tela leva uma entrada no topo de `lib/patch-notes.ts`, no mesmo commit.
