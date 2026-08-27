# Handoff — AutoMaTruth / EasyPanel / precificação multicanal

Atualizado em: 2026-07-28 (sessão da tarde/noite)
Fuso: America/Sao_Paulo

## Resumo executivo

Sessão anterior (mesmo dia): a central de revisão de precificação do Mercado
Livre foi implementada, mesclada na `main` **e já enviada** para
`origin/main` (`git rev-list --count origin/main..HEAD` = 0 no momento deste
handoff). A migration `20260728180000_ml_pricing_category_confirmation` já
estava aplicada no banco conectado.

Esta sessão: o usuário testou localmente com o projeto real "Mega10" e trouxe
4 problemas concretos, todos corrigidos e verificados ao vivo no navegador.
Um quinto problema (ambiental, não pedido) apareceu no caminho e também foi
corrigido.

- Checkout: `/Users/filipesodredasilva/Documents/API-MercadoLivre`
- Branch: `main`
- HEAD: `ad7c6f0` (igual a `origin/main` — nada dessa sessão foi commitado
  ainda)
- Push desta sessão: **não realizado** (nada foi commitado ainda)
- Deploy desta sessão: **não realizado**
- Servidor local: `http://localhost:3000` (rodando, `nohup npm run dev`,
  log em `/tmp/nextdev-main.log`)
- Chrome visível (CDP `127.0.0.1:9225`): **não respondeu mais no fim da
  sessão** — pode ter sido fechado ou trocado de porta. Reabrir/checar antes
  de reusar a automação por CDP.
- Arquivos fora do Git (propositalmente, não commitar sem pedido explícito):
  `.env copy`, este handoff.

## Estado do banco

Nova migration aplicada nesta sessão (autorizada explicitamente pelo
usuário):

```text
20260728201548_add_ml_category_path
```

Adiciona `PricingProductResult.categoryPath` (JSON com `path_from_root` da
API do Mercado Livre — raiz até a folha da categoria).

Verificação atual:

```text
43 migrations found
Database schema is up to date
```

O Prisma, ao gerar essa migration, também detectou e corrigiu um desvio de
nomes de índice pré-existente (renomeou 2 índices — `RenameIndex`, operação
só de metadado, sem reescrita de dados):

- `MarketplacePriceApproval_projectId_productReviewId_marketplace_` →
  `..._key`
- `ProductMlCompetitorSelection_competitorSetId_lastRefreshFlowId_` →
  `..._idx`

Isso não tem relação com o trabalho desta sessão; é só o Prisma alinhando o
schema com o estado real do banco.

Banco local e de produção são o **mesmo** projeto Supabase — não há
ambiente de dev separado.

## Os 4 problemas trazidos pelo usuário (todos corrigidos)

### 1. Projeto Mega10: só produto-pai apareceu, nenhum produto simples

Não era bug de filtro por tipo de produto. Diagnóstico:

- Mega10 tem 129 produtos: 16 `parent`, 1 `simple`, 112 `variation`.
- O único produto `simple` ("Chaleira Elétrica Triunfo...") tem `Custo: 0`
  na planilha importada — e mais 4 produtos `parent` também.
- `app/api/projects/[id]/generate-ml-prices/route.ts` pulava silenciosamente
  qualquer produto com `cost == null || cost <= 0` (`skipped++`, sem criar
  `PricingProductResult`) — o produto simplesmente sumia da revisão, sem
  nenhuma explicação visível.

Correção: esses produtos agora ganham uma linha de resultado com
`status: "error"` e mensagem "Sem custo válido. Defina o custo do produto no
Bling antes de gerar o preço." — aparecem na revisão (aba Alertas/Todos) em
vez de desaparecer.

### 2. Preço com vírgula: Shopee aceitava, Mercado Livre não

`components/PricingDecisionTable.tsx` (usado pelo simulador ML, reaproveitado
por `MlPricingReviewPanel`) fazia `Number(price)` puro no campo de preço —
quebra com `"78,50"` (vira `NaN`). A Shopee já usava `parseBrazilianNumber`.
Troquei o ML para o mesmo parser. Testado ao vivo: `"78,50"` agora é aceito e
dispara a cotação normalmente.

### 3. Barra "Publicar preços aprovados" feia ao rolar a página

`components/BlingPricePublisher.tsx`, presentation `sticky-bar`, usava
`position: sticky; top: 4rem`. Ao rolar a página (a lista de produtos tem
scroll próprio, mas a página toda também rola), a barra ficava grudada perto
do topo e sobrepunha a lista por baixo, um efeito visual ruim. Removido o
`sticky`/`top`/`z-index` — a barra agora rola normalmente com o resto do
layout. Confirmado visualmente (antes/depois) no navegador.

### 4. Categoria ML: caminho completo + escolha manual

Pedido: mostrar o caminho completo da categoria (não só a folha) e permitir
digitar/buscar uma categoria manualmente, como o Bling já faz na exportação
pro Mercado Livre.

Mudanças:

- Schema: nova coluna `PricingProductResult.categoryPath` (JSON de
  `{id, name}[]`, raiz → folha).
- `lib/ml-pricing-category.ts`: `resolveOfficialCategory` agora sempre busca
  `/categories/{id}` (nome + `path_from_root`), com cache em memória por
  categoria dentro do mesmo processo/rodada. Nova função exportada
  `searchMlCategorySuggestions(query)`, reaproveitada tanto na resolução
  automática quanto na busca manual.
- `app/api/pricing/results/[id]/category/route.ts`:
  - `POST` (refresh) aceita `{ action: "refresh", query?: string }` — com
    `query`, busca por esse texto (busca manual) em vez do nome do produto.
  - `PUT` **não exige mais** que a categoria esteja entre as 3 sugestões
    automáticas armazenadas — aceita qualquer categoria válida do Mercado
    Livre (a validação real continua sendo a chamada oficial
    `/categories/{id}`, não a lista de sugestões).
- `components/pricing/MlCategoryConfirmation.tsx`: mostra o caminho completo
  (breadcrumb "A > B > C") tanto nas sugestões quanto na categoria
  confirmada; campo de busca manual + botão "Buscar"; botão "Alterar
  categoria" para reabrir a busca mesmo depois de confirmada.

Testado ao vivo, fluxo completo: busca por "blusa termica feminina" → 3
resultados com caminho completo, incluindo uma categoria (`MLB31447`,
"Calçados, Roupas e Bolsas > Camisetas e Regatas") que **não** estava nas
sugestões automáticas → selecionada → "Confirmar categoria" → sucesso, preço
recotado, badge "Confirmação manual" com o caminho completo, botão "Alterar
categoria" disponível.

## Problema bônus encontrado (não pedido, mas bloqueava o teste do item 4)

`.env` local **não tinha** `ML_QUOTE_USER_ID` (só existia no ambiente de
produção do EasyPanel). Sem essa variável, `lib/ml-official-pricing-quote.ts`
lança `Error: ML_QUOTE_USER_ID nao configurado.` em toda cotação oficial de
frete/comissão — isso explicava tanto a falha ao confirmar categoria quanto,
retroativamente, por que uma rodada de "Gerar precificação" no meio da sessão
zerou os 12 produtos-pai que antes tinham funcionado (`okRows: 0`).
`.env.example` já documentava a variável corretamente; só faltava no `.env`
real. Adicionado o mesmo valor de produção (`23825292`).

## Verificação executada

- `npx vitest run`: **829/829 passando** (2 arquivos de teste ajustados para
  o novo comportamento: `tests/ml-pricing-category.test.ts` e
  `tests/pricing-category-route.test.ts` — inclusive um teste que validava o
  comportamento ANTIGO, "rejeita fora das sugestões", foi substituído por um
  que valida o comportamento novo, "aceita categoria fora das sugestões
  quando validada pelo Mercado Livre").
- `npx tsc --noEmit`: limpo.
- `npx next build`: passou.
- Validação manual no Chrome (CDP), logado como `suporte@truthcommerce.com.br`,
  projeto Mega10 aberto: os 4 pontos e o bônus testados e confirmados
  funcionando, incluindo tirar screenshot antes/depois da barra sticky.

## Estado exato do working tree (nada commitado)

```text
 M app/api/pricing/results/[id]/category/route.ts
 M app/api/projects/[id]/generate-ml-prices/route.ts
 M components/BlingPricePublisher.tsx
 M components/PricingDecisionTable.tsx
 M components/pricing/MlCategoryConfirmation.tsx
 M components/pricing/PricingWorkspace.tsx
 M lib/ml-pricing-category.ts
 M prisma/migrations/migration_lock.toml
 M prisma/schema.prisma
 M tests/ml-pricing-category.test.ts
 M tests/pricing-category-route.test.ts
 M tests/pricing-marketplace-ui.test.ts
?? prisma/migrations/20260728201548_add_ml_category_path/
```

`.env` (fora do Git) também foi alterado: adicionada `ML_QUOTE_USER_ID`.

## Próximos passos

1. Usuário revisa o diff (nenhum commit foi feito ainda nesta sessão).
2. Quando pedir explicitamente: commit e push da `main`.
3. Aguardar/verificar o deploy do EasyPanel (a migration nova é aditiva; o
   código de produção atual ignora a coluna `categoryPath` até o deploy).
4. Validar produção com Playwright/Chrome visível e reconferir `/api/health`.
5. Não executar push real de preços ao Bling sem autorização específica.
6. Considerar reabrir o Chrome visível com `--remote-debugging-port=9225`
   antes de retomar validação por CDP — não respondia mais no fim desta
   sessão.

## Configuração operacional do EasyPanel (sem mudanças nesta sessão — preservar)

No serviço web `automatruth`:

1. Builder: Dockerfile. Branch: `main`.
2. Não preencher `Command` com `npm run start`. Não preencher `Arguments`.
3. Health check HTTP: porta `3000`, caminho `/api/health`, status `200`,
   delay inicial ≥ 30s, timeout 10s, ≥ 3 tentativas.
4. Runtime no pooler de transações. `connection_limit=5` e
   `pool_timeout=30` — **nunca** `connection_limit=1` (causou o incidente
   P2024/ECHECKOUTTIMEOUT documentado em sessões anteriores).
5. `DIRECT_URL` só para migrations/operações administrativas autorizadas.

Serviços `automatruth-worker` e `olist-cron`: `automatruth-worker` também
teve o `connection_limit` corrigido em sessão anterior (editado na tela do
EasyPanel); confirmar se o usuário já salvou/implantou essa mudança lá antes
de assumir que está em produção.

## Segurança

Não registrar credenciais em documentação, commits, testes ou mensagens.

Credenciais expostas em diagnósticos antigos devem ser rotacionadas,
principalmente: PostgreSQL/Supabase, chaves de IA, Mercado Livre, Bling,
`AUTH_SECRET`, senha administrativa, service role do Supabase, chaves de
equipes, `CRON_SECRET`. Ainda pendente nas sessões anteriores — não foi
tratado nesta sessão.
