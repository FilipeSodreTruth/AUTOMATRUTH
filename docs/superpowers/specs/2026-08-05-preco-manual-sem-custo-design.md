# Preço manual sem exigir custo (ML, TikTok Shop, Shopee)

## Objetivo

Hoje, mesmo no modo "por preço manual" da geração de preços, o produto é
bloqueado (pulado, com erro "Sem custo válido. Defina o custo do produto no
Bling antes de gerar o preço.") se não tiver custo cadastrado — mesmo que o
custo não seja necessário pra decidir o preço nesse modo (o preço já vem
digitado pelo usuário). Isso obriga o usuário a "fazer conta ao contrário"
(inventar um custo fake) só pra conseguir gerar um preço manual. O pedido:
no modo manual, custo ausente não deve impedir a geração — só o lucro/margem
(que dependem de custo) ficam indisponíveis ("—") até o usuário informar um
custo real.

## Escopo confirmado com o usuário

- Vale pros 3 marketplaces: Mercado Livre, TikTok Shop e Shopee.
- Modo "por margem" continua exigindo custo normalmente (ele PRECISA de
  custo pra calcular o preço sugerido) — a mudança é só no modo manual.
- Quando custo está ausente no modo manual: preço, taxas e "você recebe"
  continuam sendo calculados e mostrados normalmente; só lucro e margem
  ficam indisponíveis ("—" na tela), não um número calculado a partir de um
  custo fake (nunca custo = 0 silencioso).
- A grade de preço manual (`components/ManualPriceGrid.tsx`) ganha a
  possibilidade de editar o custo ali mesmo, pra quem quiser ver
  lucro/margem sem sair da tela. Editar esse campo **persiste** como o
  custo oficial do produto (mesmo campo usado em qualquer outro lugar do
  app, inclusive export pro Bling) — não é um valor "só pra esse cálculo".
- Salvamento do custo editado na grade: automático ao sair do campo (mesmo
  padrão já usado nas tabelas de resultado do TikTok/Shopee hoje), sem
  precisar esperar clicar em "Gerar preços".

## Abordagem escolhida

Ajuste feito só nas 3 rotas de geração (o gate de custo obrigatório vira
condicional ao modo) — **sem** tornar `cost` opcional no tipo do motor de
cálculo compartilhado (`lib/ml-pricing-scenarios.ts` e equivalentes de
TikTok/Shopee). Isso evita qualquer risco de afetar o modo "por margem"
(que usa o mesmo motor e genuinamente precisa de custo) e mantém a mudança
concentrada nos pontos que already decidem se um produto é "gerável" ou não.

**Achado importante durante a investigação**: a tela de resultado do
Mercado Livre (`lib/pricing-decision-view.ts` → `toPricingDecision`) **já
trata custo ausente corretamente hoje** — `profit` vira `null` quando
`cost == null`, mas preço, taxas e "você recebe" continuam calculados e
exibidos normais, e o status vira "Sem custo" (não "Erro"). Ou seja, pro
ML, só a ROTA precisa mudar — a tela já está pronta pra esse caso, só nunca
foi exercitada porque a rota bloqueava antes de chegar lá.

Já as tabelas de resultado do TikTok e Shopee (`components/TikTokPricingTable.tsx`,
`components/ShopeePricingTable.tsx`) têm uma função `persistedPresentation`
que hoje descarta a apresentação INTEIRA (preço, taxas, tudo) quando
`costCents == null` — mais agressivo que o padrão do ML. Essas duas
precisam de ajuste pra só zerar lucro/margem, replicando o comportamento
que o ML já tem certo.

## Arquitetura

### 1. As 3 rotas de geração (`generate-ml-prices`, `generate-tiktok-prices`,
`generate-shopee-prices`)

Cada rota tem, confirmado nesta investigação, DOIS pontos que hoje tratam
custo ausente como bloqueio total, independente do modo:
- Uma função auxiliar de nível de linha (constrói o resultado a persistir)
  que retorna `null`/aborta cedo se `cost == null || cost <= 0`.
- O bloco principal do handler que, ao detectar `cost == null || cost <= 0`,
  cria um `PricingProductResult` com `status: "error"` e a mensagem "Sem
  custo válido..." — SEM sequer olhar se há preço manual.

**Mudança**: esses pontos passam a só aplicar o bloqueio quando
`mode !== "manual"` (ou seja, no modo margem, comportamento IDÊNTICO ao
atual). No modo manual: se `cost == null || cost <= 0`, segue em frente com
`cost = null` (nunca um valor fake tipo `0`) — a única checagem que
continua bloqueando é a de preço manual ausente (`manualPrice == null`),
que já existe e não muda. O `Custo: cost` gravado no `row`/persistido em
`PricingProductResult.cost` vira `null` nesse caso (o campo já é `Float?`
no schema — nullable, confirmado).

### 2. `lib/pricing-decision-view.ts` (ML) — SEM MUDANÇA

Já implementa exatamente o comportamento desejado (`profit: null` quando
`cost == null`, resto calculado normal, status "Sem custo"). Confirmar com
um teste que cobre esse caminho explicitamente (ver Testes), mas nenhuma
mudança de código aqui.

### 3. `components/TikTokPricingTable.tsx` e `components/ShopeePricingTable.tsx`

A função `persistedPresentation` (e a irmã usada no modo de edição ao vivo,
se houver) passa a:
- Calcular preço, taxas totais e "você recebe" INDEPENDENTE de ter custo.
- Só retornar `profitCents: null` e `marginBps: null` quando `costCents`
  for `null` (em vez de abortar a função inteira com `return null`).
- A UI (`Cell`) já deve tratar `null` como "—" nesses campos — confirmar
  padrão já usado em outras colunas da mesma tabela e replicar.

### 4. `app/api/products/[id]/cost/route.ts` (novo)

`PUT { cost: number }` — mesma lógica de persistência de
`app/api/pricing/results/[id]/cost/route.ts` (grava `ProductReview.cost` +
`rawSpreadsheetData.Custo`, invalida `MarketplacePriceApproval` aprovados
do produto), mas resolvido direto por `productReviewId` (via
`ensureProjectAccess`), sem depender de um `PricingProductResult` já
existente — a grade de preço manual roda ANTES da geração, então não há
resultado ainda nesse ponto.

### 5. `components/ManualPriceGrid.tsx`

Coluna "Custo" deixa de ser texto estático e vira um `Input` editável
(mesmo componente/estilo já usado na coluna "Preço manual" ao lado). Estado
local de edição + `onBlur` chama `PUT /api/products/${productId}/cost`
diretamente (sem esperar o botão "Gerar preços" — confirmado: salva sozinho
ao sair do campo). Falha ao salvar mostra um aviso inline discreto na
própria linha, sem travar o resto da grade.

## Testes

- `lib/pricing-decision-view.ts`: teste explícito de `cost: null` →
  `profit: null`, `status: "Sem custo"`, mas `netReceivable`/`taxAmount`/
  `extraFeeAmount` continuam números (não `null`) — trava esse
  comportamento já correto contra regressão futura.
- `persistedPresentation` (TikTok e Shopee, extraídas/testadas via os
  arquivos de teste que as tabelas já tiverem, ou novo teste dedicado se
  a função for exportada): custo nulo → preço/taxas/você-recebe calculados,
  só lucro/margem nulos.
- As 3 rotas: teste de que, no modo manual, produto sem custo NÃO é mais
  pulado/erro (desde que tenha preço manual válido) — e que no modo margem
  o comportamento de bloqueio por falta de custo continua idêntico ao
  atual (regressão).
- `app/api/products/[id]/cost/route.ts`: teste leve espelhando o já
  existente em `/api/pricing/results/[id]/cost` (grava cost +
  rawSpreadsheetData, invalida aprovações).

## Fora do escopo desta sessão

- Tornar `cost` opcional no tipo compartilhado do motor de cálculo
  (`MlPriceEvaluationInput` e equivalentes) — decisão explícita de manter
  o motor intacto, mudança concentrada nas rotas.
- Editar custo em qualquer outra tela além da grade de preço manual (as
  tabelas de resultado do TikTok/Shopee já têm edição de custo pós-geração,
  isso não muda).
- Mudar como o modo "por margem" trata custo ausente (continua bloqueando
  igual a hoje).
