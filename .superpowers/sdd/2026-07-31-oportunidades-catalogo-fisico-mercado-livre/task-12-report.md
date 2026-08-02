# Task 12 — Promoção de finalistas e handoff financeiro oficial

## Status

Implementação concluída e aprovada no recheck independente, sem achados críticos ou importantes pendentes.

## RED

1. `npx vitest run tests/opportunity-finalist.test.ts`
   - Falhou porque `@/app/api/opportunities/items/[id]/finalist/route` não existia.
   - O erro confirmou que os testes exercitavam a nova fronteira HTTP, não comportamento preexistente.
2. `npx vitest run tests/opportunity-ui-interactions.test.ts`
   - 2 testes falharam: o detalhe não explicava o handoff financeiro e não havia formulário/erro acessível de promoção.

## GREEN

1. `npx vitest run tests/opportunity-finalist.test.ts`
   - 18/18 testes passaram.
2. `npx vitest run tests/opportunity-ui-interactions.test.ts`
   - 6/6 testes passaram.
3. `npx tsc --noEmit && npx vitest run tests/opportunity-finalist.test.ts tests/opportunity-ui-interactions.test.ts`
   - TypeScript sem erros; 24/24 testes passaram.
4. `npx vitest run tests/opportunity-finalist.test.ts tests/generate-ml-prices-route-engine-integration.test.ts tests/ml-official-pricing-quote.test.ts tests/opportunity-ui-interactions.test.ts tests/opportunity-ui.test.ts tests/opportunity-study-route.test.ts && npx tsc --noEmit`
   - 6 arquivos e 75/75 testes passaram; TypeScript sem erros.
5. `npm test`
   - 117 arquivos e 1.335/1.335 testes passaram.
6. Após code review, novos ciclos focados:
   - `npx vitest run tests/opportunity-finalist.test.ts`: 20/20 passaram.
   - `npx vitest run tests/opportunity-ui-interactions.test.ts`: 7/7 passaram.
   - `npx tsc --noEmit`: sem erros.
7. Handoff consumido pelo fluxo oficial:
   - RED `npx vitest run tests/pricing-page-competitor-query.test.ts`: 2 falhas, pois projeto/produto ainda não eram validados nem passados ao painel.
   - RED `npx vitest run tests/pricing-marketplace-ui.test.ts -t 'handoff abre'`: falhou porque o produto finalista não abria/não recebia foco no grid manual.
   - GREEN `npx vitest run tests/pricing-page-competitor-query.test.ts tests/pricing-marketplace-ui.test.ts -t 'handoff|rejeita handoff|seleciona no painel' && npx tsc --noEmit`: 3 testes passaram e TypeScript sem erros.
   - GREEN de regressão: 8 arquivos e 143/143 testes passaram, incluindo rota/UI de oportunidades, página/painéis de pricing e motores oficiais; TypeScript sem erros.
8. Hardening do marketplace após recheck:
   - RED `npx vitest run tests/pricing-page-competitor-query.test.ts -t 'rejeita handoff parcial'`: o desvio de um par válido para `marketplace=shopee` ainda resolvia a página.
   - GREEN `npx vitest run tests/pricing-page-competitor-query.test.ts && npx tsc --noEmit`: 9/9 testes passaram e TypeScript sem erros. Pares parciais e marketplace diferente de ML são rejeitados.
9. Verificação final fresca: `npm test && npx tsc --noEmit && git diff --check`
   - 117 arquivos e 1.342/1.342 testes passaram; TypeScript sem erros; diff sem whitespace inválido.

## Decisões

- A rota exige sessão admin, projeto atual e item cujo lote pertence simultaneamente ao projeto, ao criador atual e a `studyType="catalog_opportunity"`. O mesmo escopo é repetido dentro da transação e no update do vínculo para impedir IDOR e TOCTOU.
- A promoção aceita tanto `investigate_first` quanto uma escolha manual explícita do operador. O `ProductReview` permanece em `pending_review`; a resposta não registra nem sugere aprovação financeira.
- O payload JSON aceita somente `cost`, `initialStock` e os opcionais `minimumPrice`, `weight`, `dimensions`. Tipos, chaves exatas, inteiros e limites são validados antes da transação.
- O identificador é determinístico: `rowId="opportunity-{itemId}"`, sob a unicidade real `(projectId,rowId)`. Um `upsert` e o vínculo `finalistProductReviewId` acontecem na mesma transação `Serializable`, com até três tentativas apenas para `P2034`.
- Repetições atualizam custo, preço mínimo, estoque e embalagem no mesmo `ProductReview`; nunca criam um segundo identificador lógico.
- O perfil confirmado é lido do snapshot real e mapeado para nome, SKU/código, marca e tipo. `rawSpreadsheetData` usa as chaves já consumidas pela precificação (`Custo`, `Preço`, `Estoque`, `PesoBruto`, `Altura`, `Largura`, `Profundidade`) e inclui metadados de origem, ator, conclusão e perfil completo para auditoria.
- O contrato canônico de perfil é reutilizado; `brand` e `fabricLine` nulos continuam válidos e nenhuma chave de marca/embalagem é fabricada no raw.
- Nenhuma fórmula de taxa, frete, margem ou preço foi adicionada. A rota retorna a URL contratada do fluxo existente: `/precificacao?project={projectId}&product={productReviewId}`.
- A página oficial valida que `project` é exatamente o projeto corrente acessível e que `product` pertence ao grid elegível desse projeto. Combinações parciais, projeto divergente e produto fora do escopo retornam not-found sem trocar o projeto por query string.
- Um handoff válido abre o modo de preço manual já existente, destaca a linha do finalista com tokens do tema e leva o foco ao input correspondente. Fórmulas e geração em lote não foram alteradas.
- A UI usa os componentes/tokens existentes, expõe unidades, limites, loading por `aria-busy`/`role=status`, erro por `role=alert`, esclarece que a promoção não é aprovação financeira e navega somente pela `pricingUrl` retornada.

## Cobertura

- JSON/content-type/tamanho, chaves desconhecidas e tipos inválidos.
- Valores zero, negativos, fracionários onde proibidos, excessivos e dimensões parciais.
- 401, 403, ausência de projeto, item fora do escopo e mudança de escopo dentro da transação.
- Escolha manual, mapeamento de perfil, payload auditável e status financeiro pendente.
- Idempotência sequencial, identidade concorrente, retry serializável, valores atualizados e falha transacional.
- Fake transacional stateful cobrindo uma única linha/vínculo persistidos sob concorrência, rollback após upsert quando o vínculo falha e retry posterior sem órfão.
- UI de handoff, payload completo, navegação pela URL oficial e erro acessível.
- UI bloqueada com orientação explícita enquanto o perfil ainda não foi confirmado.

## Code review

- Nenhum achado crítico.
- Corrigido achado importante: perfis canônicos com `brand`/`fabricLine` nulos eram rejeitados.
- Reforçados os testes de persistência concorrente e rollback, antes limitados a argumentos de mocks.
- Corrigidos dois achados menores: media type exato e pré-requisito de perfil visível/bloqueado na UI.
- O handoff `project`/`product` passou a ser validado e consumido após autorização explícita do coordenador para a ampliação mínima de escopo; nenhuma regra financeira foi modificada.
- O recheck independente final não encontrou achados críticos ou importantes. O minor de override de marketplace foi fechado com RED/GREEN e cobertura para parâmetros parciais.

## Concerns

- A garantia concorrente em produção depende da constraint já existente `@@unique([projectId, rowId])` e do upsert nativo do PostgreSQL/Prisma. O fake transacional cobre contenção lógica, commit/rollback e contagem persistida, mas a suíte não sobe uma instância PostgreSQL real.

## Fix round 1 — confirmação persistida do perfil

### Causa raiz

- A primeira versão considerava `profileJson` estruturalmente válido suficiente para promoção. No domínio de oportunidades, confirmação não é um boolean/coluna: ela é comprovada pela evidência persistida `profile-confirmation:<itemId>`.
- A semântica autoritativa já usada por `validatePrerequisites` em `lib/opportunities/run-item.ts` exige `rawPayload` JSON objeto cujo campo `profile`, após serialização, seja exatamente o snapshot parseado de `profileJson`.

### RED

- `npx vitest run tests/opportunity-finalist.test.ts`
  - 5 falhas esperadas: a rota não selecionava confirmação e ainda respondia 200 para evidência ausente, JSON inválido, payload não objeto e perfil stale.
  - Todos os casos verificaram que nenhum upsert/vínculo deveria ocorrer em conflito.

### GREEN

- `npx vitest run tests/opportunity-finalist.test.ts && npx tsc --noEmit`
  - 25/25 testes passaram e TypeScript ficou sem erros na primeira implementação.
- Regressões relacionadas: 8 arquivos e 191/191 testes passaram, com TypeScript e diff limpos.
- Suíte completa: 117 arquivos e 1.347/1.347 testes passaram.

### Decisões

- A mesma busca transacional escopada do item inclui somente evidência com `batchId` atual e `evidenceKey=profile-confirmation:<itemId>`.
- A evidência relevante é escolhida deterministicamente por `capturedAt desc, id desc`, com `take: 1`.
- Ausência, `rawPayload` inválido/não objeto ou divergência exata de perfil retornam 409 antes de `ProductReview.upsert` e antes do vínculo.
- Nenhuma coluna ou flag `profileConfirmed` foi criada; idempotência, anti-IDOR e handoff oficial permanecem inalterados.

### Recheck TOCTOU de batch

- O revisor identificou que o filtro de evidência usava o `batchId` da leitura pré-transacional. Um item movido entre dois batches válidos poderia carregar uma evidência antiga ligada ao mesmo `itemId`.
- RED `npx vitest run tests/opportunity-finalist.test.ts -t 'mudou de batch'`: a rota ainda respondia 200 para outer batch A, snapshot transacional B e evidência antiga A.
- GREEN `npx vitest run tests/opportunity-finalist.test.ts && npx tsc --noEmit`: 26/26 testes passaram e TypeScript ficou sem erros.
- A leitura transacional agora inclui o `batchId` original no `where` e rejeita explicitamente qualquer `current.batchId` divergente antes de interpretar evidência ou escrever produto/vínculo.
- Verificação relevante final: 8 arquivos e 192/192 testes passaram; `npx tsc --noEmit` e `git diff --check` passaram.
- Recheck independente final: nenhum achado crítico ou importante; verdict `Ready to merge — Yes`.
