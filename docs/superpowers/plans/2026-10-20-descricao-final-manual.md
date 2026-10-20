# Plano: descrição final manual

**Objetivo:** disponibilizar as duas ações pedidas no painel de descrição manual.

**Arquitetura:** uma rota dedicada salva descrição final e título em transação; o gerador de texto aceita resposta contendo apenas título. A referência continua usando as rotas existentes. O PR usa uma worktree isolada a partir de `origin/main`, preservando seus modelos, tentativas, validações de título e alertas de especificações.

## Tarefas

- [x] Criar e executar testes de `tests/final-description-route.test.ts`: conteúdo exato, escape HTML, título limitado, ausência de geração de descrição, erros sem gravação e validação de entrada.
- [x] Implementar `buildProductTitlePrompt` e opção `titleOnly` em `lib/ai-copy.ts`; criar `app/api/products/[id]/final-description/route.ts` com transação e erro em português.
- [x] Criar e executar testes de interação em `tests/manual-description-panel.test.ts`: ações independentes, falha ao salvar referência impede geração, texto final não salvo como referência, falhas de rede liberam botões e atualizações aparecem no editor.
- [x] Alterar `components/ManualDescriptionPanel.tsx` e sincronizar propriedades atualizadas de `components/ProductAiPanel.tsx` sem desmontar o painel ou perder edições abertas.
- [x] Proteger exportação e ajustes posteriores com marcador de descrição final; testar em `tests/final-description-export.test.ts` e `tests/generate-ai-route.test.ts`. Compartilhar conversão literal em `components/products/text-html.ts`.
- [x] Executar testes focados, suíte completa e `tsc --noEmit`; revisar o diff e registrar resultado em `HANDOFF.md` e novidade em `lib/patch-notes.ts`. Sem commit de alterações anteriores ou deploy.

Comandos: `npx vitest run tests/final-description-route.test.ts tests/manual-description-panel.test.ts tests/generate-ai-route.test.ts tests/ai-copy-*.test.ts`; `npm test`; `npx tsc --noEmit --incremental false`.

Resultado na branch do PR: 28 testes focados passaram; suíte completa com 2822 testes passando em 268 arquivos. TypeScript e build passaram. Revisão independente concluída sem achados remanescentes. O modo experimental local com Jev não integra a função.
