# Implementação de custo e limites do assistente

Objetivo: ledger durável e cotas aplicadas no servidor, painel admin e prompt restrito ao projeto. Executar na worktree existente, banco local exclusivo.

1. [x] Escrever testes para ciclo de custo e bloqueios; adicionar schema/migration aditivos, módulo de contabilidade e política. Gerar Prisma e aplicar SQL somente no banco local explicitamente verificado.
2. [x] Integrar geração/revisão com transporte auditado; envolver execução no store antes de qualquer chamada paga e finalizar mesmo em erro. Não alterar idempotência de respostas persistidas. Mapear avisos seguros no chat e revisar recusas fora de escopo.
3. [x] Adicionar relatório/configuração somente admin em /usage?tab=assistentes, com reservas separadas de custos informados e política configurável. Sem conteúdo de conversa nos logs de custo.
4. [x] Testar concorrência/cotas em PostgreSQL e HTTP locais reais, transporte e falhas controladas, Luna real e UI. Rodar suíte assistant + TypeScript, revisão independente e build isolado. Registrar limites de validação e nenhum deploy.
