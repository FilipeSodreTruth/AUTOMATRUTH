# Seleção manual de anúncios — Implementation Plan

> **For agentic workers:** Executar nesta sessão, com testes antes das mudanças e revisão ao concluir.

**Goal:** Permitir escolher os anúncios comparados e atualizar automaticamente o veredito e a planilha.

**Architecture:** Faixa manual explícita no motor, reaproveitamento das cotações oficiais gravadas e endpoint transacional por produto. A tela edita somente um produto por vez e recebe o resultado persistido.

**Tech Stack:** Next.js, React, Prisma, Vitest.

## Global Constraints

- Sem migração nem mudanças no fluxo de revisão de catálogo.
- Sem cotações externas ou alterações em dados reais durante testes.
- Seleção vazia fica sem comparação; seleção manual pequena recebe aviso.
- Valores oficiais dos quatro cenários permanecem inalterados quando só muda a seleção.
- Preservar o trabalho já existente no checkout e aplicar a mudança à aplicação local.

### 1. Motor e representação do resultado

- [x] Adicionar testes em `tests/price-verdict.test.ts` e `tests/competitiveness.test.ts` para seleção explícita de 0/1/mais de 10 anúncios e manutenção da política automática.
- [x] Estender `marketBand(..., manualSelection = false)` e `priceVerdict({ ..., manualSelection })` sem mudar seus padrões.
- [x] Extrair o formatador e o resumo de `app/api/opportunities/studies/[id]/competitiveness/route.ts` para `lib/opportunities/competitiveness-view.ts`.
- [x] Criar `lib/opportunities/scan-selection.ts` para recalcular um produto usando somente os preços-alvo oficiais do snapshot, com testes do resultado e CSV.

### 2. Persistência e integração

- [x] Criar testes de `PATCH /api/opportunities/scan/item/[id]/comparables`: escopo, validação, seleção vazia, persistência conjunta, conflito e preservação dos demais produtos.
- [x] Implementar o endpoint com `{ selectedIds: string[], expectedRevision: string }`, validação de pertencimento e preços, transação e comparação de `updatedAt`.
- [x] Ajustar recálculo completo e simulação para reconhecer escolhas manuais de market_scan; impedir sobrescrita concorrente do snapshot.

### 3. Tela e verificação

- [x] Testar checkboxes, ação de usar um anúncio, salvamento automático, erro recuperável e atualização do resultado sem navegar para fora.
- [x] Adicionar controles nos cards, estado de salvamento por produto e trava de exportação/recálculo durante alterações.
- [x] Executar testes focados de oportunidades, TypeScript, sintaxe/diff e revisão independente.
- [x] Informar onde usar a função e as verificações concluídas.

## Validação concluída

- 39 arquivos / 702 testes de Oportunidades passaram.
- Regressões verificadas antes das correções: seleção manual pequena, anúncios fora da faixa automática, controles da tela, seleção vazia após recálculo e versão antiga em outra aba.
- Revisão independente concluída sem achados restantes; 85 testes focados reexecutados pelo revisor.
- `git diff --check` limpo.
- TypeScript da aplicação passou usando configuração temporária que exclui apenas quatro scripts de diagnóstico preexistentes: `diag-products-count-snapshot.ts`, `diag-products-latency.ts`, `diag-products-packed-query.ts` e `diag-products-runtime.ts`. A checagem geral permanece bloqueada pelos erros anteriores desses arquivos (imports de worktree ausente, tipos implícitos e alvo de expressão regular).
- Sem migração, alteração de seleções reais, consulta ao Mercado Livre, commit ou deploy. Aplicado no checkout local da aplicação.

## Integração para PR — 2026-10-21

- Reunido com a correção de grade do produto pai na criação Olist, na branch `feat/oportunidades-selecao-olist-grade`, baseada na main `ee46bec`.
- Na branch isolada, suíte completa passou: 276 arquivos / 2884 testes. TypeScript integral e build de produção também passaram, sem excluir scripts nem arquivos da checagem.
- As falhas gerais do checkout local não aparecem nesta base atualizada. Demais alterações locais foram preservadas.
