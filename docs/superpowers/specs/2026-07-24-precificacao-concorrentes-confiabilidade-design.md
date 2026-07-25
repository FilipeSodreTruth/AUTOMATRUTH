# Precificação por projeto: confiabilidade da busca de concorrentes — Design

- **Data:** 2026-07-24
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** melhorar a confiabilidade da busca de concorrentes do Mercado Livre no fluxo de precificação **por projeto** ("Gerar preços ML"), sem alterar a fórmula de preço sugerido.

## 1. Contexto e problema

O AutomaTruth já tem um motor de precificação (`lib/pricing-engine.ts`) usado por dois fluxos:
- **Por projeto** (`app/api/projects/[id]/generate-ml-prices/route.ts`, botão "Gerar preços ML"): roda em lote sobre os produtos do projeto (inclusive os importados do Bling), grava só agregados (`ProductReview.mlSuggestedPrice/mlCompetitorAverage/mlShippingCost/mlFeePercent/mlPricedAt`). **Não salva concorrentes individuais nem tem tela de revisão.**
- **Avulso** (`app/precificacao`, upload de planilha própria → `PricingRun`/`PricingProductResult`/`PricingCompetitor`): já tem revisão de concorrentes (`PricingCompetitorReview.tsx`), busca complementar via extensão Chrome/navegador, e histórico de preços.

O preço sugerido **não usa concorrentes na fórmula** hoje (é custo + taxas + margem desejada) — decisão mantida neste projeto. Concorrente entra só como comparação pós-cálculo ("acima/abaixo do mercado").

**Problema:** a descoberta de concorrentes (usada só para essa comparação, mas essencial pro operador confiar no preço) falha de duas formas com frequência parecida:
1. Produto sem match nenhum no catálogo do ML (comum em produtos importados do Bling, sem GTIN/anúncio vinculado).
2. Match de catálogo errado (heurística de similaridade de título aceita candidatos de baixa confiança).

E o fluxo por projeto — o mais usado no dia a dia com clientes — não tem ferramenta nenhuma pra revisar/corrigir isso.

## 2. Decisões (do brainstorming)

- **Fórmula de preço sugerido não muda.** Continua custo + taxas + margem; concorrente continua sendo comparação, não input do cálculo.
- **Escopo é só o fluxo por projeto.** O fluxo avulso não é tocado na UX — só seus componentes/modelos são **reaproveitados** internamente.
- **Reaproveitar a infra existente em vez de duplicar:** "Gerar preços ML" passa a criar um `PricingRun` por baixo dos panos, ganhando de graça a revisão de concorrentes (`PricingCompetitorReview`), a busca complementar via extensão/navegador, e o modelo `PricingCompetitor` — sem construir nada novo de UI de revisão.
- **Revisão de concorrentes é do projeto, não de quem clicou o botão.** `PricingRun` hoje só é visível para `userId` dono; para rodadas de projeto, qualquer usuário com acesso àquele projeto deve poder ver/revisar.
- **Vínculo de anúncio já confirmado na curadoria é o sinal de maior confiança** e entra numa escada de prioridade antes de qualquer busca automática:
  1. `ReviewDecision.decision === "confirmed"` (com `candidateId` → `MercadoLivreCandidate`) → usa `mlProductId`/`mlItemId` direto, **pula a validação por IA** (já confirmado por humano).
  2. Vínculo fraco (`decision` = `partial_reference` | `visual_reference` | `manual_source`) → usa como candidato de partida de alta prioridade, mas passa pela validação por IA.
  3. GTIN (já confiável hoje, sem mudança).
  4. Busca por domínio/título (heurística atual) → candidatos passam pela validação por IA.
  5. Nada encontrado/confirmado → estado "sem concorrente confiável" (já existe), fica disponível pra busca manual/extensão na tela de revisão.
- **Validação por IA substitui a aceitação cega de candidatos heurísticos** (passos 2 e 4 acima): em vez de aceitar "top 3 candidatos mesmo com baixa similaridade", cada candidato é julgado pela IA já usada no app (mesma `AI_API_KEY`/`AI_MODEL`) — só candidatos confirmados viram fonte de concorrentes.

## 3. Arquitetura

### 3.1 Schema (Prisma) — aditivo

```prisma
model PricingRun {
  // ...campos existentes...
  projectId String?
  project   Project? @relation(fields: [projectId], references: [id], onDelete: Cascade)
}

model PricingProductResult {
  // ...campos existentes...
  productReviewId String?
  productReview    ProductReview? @relation(fields: [productReviewId], references: [id], onDelete: SetNull)
}
```

- `PricingRun.projectId` nullable: `null` = rodada avulsa (comportamento atual, dono é `userId`); preenchido = rodada disparada por "Gerar preços ML" num projeto.
- `PricingProductResult.productReviewId` nullable: link de volta pro produto original, usado para sincronizar os agregados em `ProductReview` depois do processamento.
- Migration puramente aditiva (2 colunas nullable + FKs), sem alterar linhas existentes.

### 3.2 Regra de acesso a `PricingRun`

Uma rodada é visível/revisável por um usuário se:
- `run.userId === user.id` (comportamento atual, cobre rodadas avulsas), **ou**
- `run.projectId` está preenchido **e** o usuário tem acesso àquele projeto (`canAccessProject`, mesma regra já usada em `lib/project-context.ts` para produtos/export/etc).

### 3.3 "Gerar preços ML" (project route) passa a criar um `PricingRun`

`app/api/projects/[id]/generate-ml-prices/route.ts` deixa de gravar só agregados direto no `ProductReview`. Novo fluxo:
1. Cria um `PricingRun` novo com `projectId` preenchido a cada execução (mesma semântica já usada no fluxo avulso: cada "Gerar preços ML" é uma rodada nova, não atualiza uma rodada anterior). A tela "Revisar concorrentes" do projeto (seção 3.6) sempre mostra a rodada mais recente daquele `projectId`.
2. Para cada produto do projeto: resolve a fonte de concorrentes pela escada de prioridade (seção 3.4), roda `calculatePricingForRow` (fórmula inalterada), grava `PricingProductResult` (com `productReviewId`) + seus `PricingCompetitor`s.
3. Espelha os agregados (`suggestedPrice`, `competitorAverage`, `shippingCostAmount`, `marketplaceFeePercent`) de volta em `ProductReview.mlSuggestedPrice/mlCompetitorAverage/mlShippingCost/mlFeePercent/mlPricedAt` — mantém CSV (`/api/projects/[id]/price-sheet`) e qualquer tela que já lê esses campos funcionando sem mudança.

### 3.4 Resolução da fonte de concorrentes (nova função em `lib/pricing-engine.ts` ou módulo irmão)

Nova função, chamada antes do `executeMlLookup` atual, por produto:

```
resolveCompetitorSource(productReview) →
  1. Busca a ReviewDecision mais recente do produto, com o candidate incluído
     (orderBy createdAt desc, take 1 - mesmo padrao ja usado em outras rotas,
     ex.: INCLUDE de app/api/export/bling-api/route.ts)
  2. decision === "confirmed"? → retorna { catalogProductId: candidate.mlProductId, itemId: candidate.mlItemId, skipAiValidation: true }
  3. decision em [partial_reference, visual_reference, manual_source]? → retorna candidato como semente de alta prioridade, skipAiValidation: false
  4. Sem decisão utilizável (nenhuma ReviewDecision, ou decision fora dessas 4) → null (segue fluxo atual: GTIN → domínio/título)
```

Se `catalogProductId` vier do vínculo confirmado mas `mlItemId` sem `mlProductId` associado, busca `GET /items/{mlItemId}` na API do ML pra obter o `catalog_product_id` real antes de buscar concorrentes (`GET /products/{id}/items`).

### 3.5 Validação de candidatos por IA

Nova função `validateCatalogCandidates(product, candidates)`:
- Para cada candidato (vindo da busca por domínio/título, ou do vínculo fraco como semente), monta um prompt curto com nome/marca/atributos do produto e do candidato, pedindo confirmação sim/não de que é o mesmo item.
- Usa a mesma infraestrutura de IA já configurada no app (`AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`, mesmo padrão de chamada usado pra título/descrição).
- Só candidatos confirmados seguem para `fetchCompetitors`. Sem nenhum confirmado → produto cai no estado "sem concorrente confiável" (mesmo estado que hoje já existe e já habilita a busca manual/extensão na revisão).
- Candidato vindo de vínculo **confirmado** (passo 1 da escada) pula esta validação inteiramente.

### 3.6 UI

- Projeto ganha um link/aba **"Revisar concorrentes"** apontando para uma view que reaproveita `PricingCompetitorReview.tsx`/`PricingResultCard.tsx`, filtrada pela última `PricingRun` do projeto (via `projectId`). Mesma tela, mesmo componente, só filtrado por projeto em vez de por `PricingRun` avulsa.
- Botão "Gerar preços ML" continua onde está (`MlPricingPanel.tsx`); resultado (aviso de conclusão, contagem) segue o mesmo padrão visual do fluxo avulso.

## 4. Erros e bordas

- Produto sem `ReviewDecision` nenhuma → segue fluxo atual (GTIN → domínio/título → validação IA), sem regressão.
- Chamada de validação por IA falhando (erro de rede/API) → trata como "não confirmado" (mesmo destino do "nada encontrado"), nunca aceita um candidato por causa de uma falha da IA — falha segura.
- Vínculo confirmado aponta para um `mlItemId`/`mlProductId` que não existe mais no ML (removido/alterado) → `fetchCompetitors` retorna vazio, produto cai em "sem concorrente confiável", não quebra o lote.

## 5. Fora de escopo (não-objetivos)

- Mudar a fórmula de preço sugerido para usar concorrentes como input.
- Alterar a UX do fluxo avulso (só seus componentes/modelos internos são reaproveitados).
- Levar o histórico global de preços (`/precificacao/historico`) para o contexto de projeto.
- Mudar o matching por GTIN (já confiável, sem alteração).
- Melhorar a busca por domínio/título em si (a validação por IA filtra os resultados dela, mas o algoritmo de busca/ranking heurístico não é redesenhado).

## 6. Testes (Vitest)

1. `resolveCompetitorSource`: decisão `confirmed` → retorna direto com `skipAiValidation: true`; decisão fraca → retorna semente com `skipAiValidation: false`; sem decisão → `null`.
2. `validateCatalogCandidates`: candidato confirmado pela IA passa; rejeitado é descartado; falha de chamada da IA descarta (fail-safe).
3. Regra de acesso a `PricingRun`: dono por `userId` funciona (regressão); acesso por `projectId` + `canAccessProject` funciona; usuário sem acesso ao projeto é negado.
4. `generate-ml-prices` route: cria `PricingRun` com `projectId`; grava `PricingProductResult` com `productReviewId`; espelha agregados em `ProductReview` (mantém contrato atual do CSV/telas existentes).

## 7. Migração / rollout

- Migration aditiva (2 colunas nullable + FKs) — sem impacto em dados existentes.
- Rodadas avulsas continuam idênticas (`projectId` fica `null`, regra de acesso por `userId` inalterada).
- Produtos já processados pelo fluxo por projeto antes desta mudança não têm `PricingProductResult`/`PricingCompetitor` retroativos — só rodadas novas passam a gerá-los.
