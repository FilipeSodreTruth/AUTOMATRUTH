# Correção de imagens com histórico — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Fazer correções usarem a imagem rejeitada, acumular pedidos e preservar versões recuperáveis.

**Architecture:** Contexto puro compartilhado entre TypeScript e robô JavaScript. Persistência em ProductImage e ProductImageRevision, com geração identificada e arquivos imutáveis. UI consome as rotas existentes e uma rota de histórico.

**Tech Stack:** Next.js 15, React 19, Prisma 5, PostgreSQL, Vitest, scripts Node ESM.

## Global Constraints

- Preservar o estado inicial do workspace; editar na cópia isolada.
- Gerações reais autorizadas somente no projeto local de teste; nenhuma mutação no banco de produção.
- Primeira geração mantém comportamento atual; edição exige a imagem base e referências escolhidas.
- Todo pedido vale somente para a própria foto. Acumular em ordem cronológica, com prioridade ao mais recente em conflito.
- Gerador antigo não recebe correções que não sabe processar.
- Revisões guardam prompt completo e referências; nomes de arquivo são únicos.
- Aprovação continua humana e endpoints mantêm autorização por projeto.

### Task 1: Contexto e persistência

**Files:** `scripts/image-edit-context.mjs`, declaração `.d.ts`, `lib/image-revisions.ts`, `prisma/schema.prisma`, migration aditiva, `tests/image-edit-context.test.mjs`, `tests/image-revisions.test.ts`.

**Interfaces:** `buildImageEditContext({image, referenceUrls})` produz `{baseUrl, referenceUrls, prompt}` ou null. `appendCorrection(history, entry)` mantém a ordem dos pedidos da foto. `saveGeneratedImage` arquiva versão anterior e nova em transação, condicionada à geração reivindicada.

- [x] Escrever testes de acumulação, prioridade, papéis das referências e snapshots com URLs distintas.
- [x] Rodar `npx vitest run tests/image-edit-context.test.mjs tests/image-revisions.test.ts` e observar falhas.
- [x] Adicionar campos de histórico/claim e tabela de revisões; gerar cliente Prisma apenas localmente.
- [x] Implementar helpers e repetir os testes.

### Task 2: APIs e reivindicação

**Files:** `app/api/products/[id]/images/route.ts`, nova rota `images/history/route.ts`, `lib/image-claim.ts`, `app/api/images/claim/route.ts`, `app/api/images/upload/route.ts`, `app/api/images/pending/route.ts`, testes correspondentes.

**Interfaces:** PATCH aceita `referenceSlot`; não há flags para propagar ou apagar pedidos. GET history aceita `slot`; POST history recebe `slot`, `revisionId`. Claim retorna `generationId`, token de cancelamento e o contexto fresco da imagem; release exige generationId quando houver e preserva conteúdo anterior.

- [x] Escrever casos de acesso negado, referência de outro produto recusada, arquivo legado arquivado, pedido preservado em falha e entrega stale rejeitada.
- [x] Executar testes, confirmar vermelho.
- [x] Implementar validação, snapshots, claim atômico e restauração.
- [x] Executar testes focados e corrigir regressões.

### Task 3: Geração paga e robô

**Files:** `lib/openai-image.ts`, `scripts/text-image-worker.ts`, `scripts/codex-image-robot.mjs`, testes de payload e de integração de contexto.

**Interfaces:** `generateOpenAiImage` aceita `editReferenceUrls`; mantém `referenceUrl` como alternativas da primeira geração. Worker e robô usam o mesmo contexto, base primeiro, referências sem omissão silenciosa. Salvam prompt completo e generationId.

- [x] Testar que a requisição de edição envia base, foto escolhida e produto na ordem correta; download de base falhando impede chamada paga.
- [x] Observar falhas e implementar extensão multipart `image[]`.
- [x] Integrar contexto fresco do claim nos dois motores, com falha devolvendo o pedido à fila.
- [x] Executar testes de geração, fila, claim e prompts existentes.

### Task 4: Interface e validação final

**Files:** `components/ProductImagesPanel.tsx`, componentes de correção/histórico separados, testes de UI com happy-dom.

**Interfaces:** Campo de pedido e referência opcional apenas nas imagens deste produto; sem controles de escopo ou de substituição do histórico. Histórico mostra versões e permite restaurar sob revisão humana.

- [x] Escrever teste de seleção, envio do pedido e restauração sem aprovar.
- [x] Observar falha e implementar componentes com estados de carregamento/erro.
- [x] Executar testes focados, suíte, TypeScript, validação Prisma e build.
- [x] Revisar diff da tarefa contra o snapshot inicial; registrar limitações de migração/publicação no handoff.

## Resultado da execução

Implementação concluída na worktree `correcao-imagens-historico`. Evidência e sequência de publicação em `docs/superpowers/specs/2026-10-28-correcao-imagens-historico-validacao.md`.

O workspace original e a prévia permaneceram intactos. O PR foi preparado em outra worktree sobre a main atual, aplicando somente o delta desta tarefa e excluindo o snapshot local de trabalhos anteriores.
