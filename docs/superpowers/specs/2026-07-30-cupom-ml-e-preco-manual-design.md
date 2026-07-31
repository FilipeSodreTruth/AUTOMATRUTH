# Cupom ML (preço/margem alvo -> desconto) e modo "por preço manual"

Duas features independentes registradas no HANDOFF.md em 2026-07-30. Cada uma
tem sua seção própria; a implementação pode (e deve) ser feita em PRs/planos
separados.

## Feature 1 — Calculadora de cupom Mercado Livre

### Objetivo

O fluxo hoje só vai de "margem desejada" para "preço calculado". O pedido é o
inverso para cupom: o usuário informa o preço final (ou a margem final) que
quer que o anúncio tenha DEPOIS de aplicar um cupom de desconto, e o sistema
calcula quanto de cupom (% ou R$) é necessário dar para chegar lá.

### Premissa de negócio (confirmada com o usuário, não com a documentação do ML)

A busca na documentação oficial do Mercado Livre não confirma explicitamente
a base de cálculo da comissão quando há cupom. Adotamos, por decisão do
usuário, a seguinte premissa: **a comissão do Mercado Livre é calculada sobre
o preço já com o desconto do cupom aplicado** (o preço que o comprador
efetivamente paga), exatamente como se fosse uma venda normal àquele preço.
Isso implica que "preço final pós-cupom" não precisa de nenhuma regra nova de
comissão/frete: ele é avaliado pelas mesmas funções que já avaliam qualquer
preço normal. Se essa premissa se mostrar incorreta num teste real de cupom
mais adiante, só a definição de `precoTabela` (ver abaixo) muda; a estrutura
do cálculo (diferença entre dois preços já suportados pelo motor) continua
válida.

### Cálculo

```
precoTabela   = preço atualmente anunciado do produto (suggestedPrice/currentPrice já persistido)
precoFinal    = resolvido pelo motor existente, sem mudança:
                - modo "margem alvo"  -> calculateMlPricingScenario (convergência já existente)
                - modo "preço alvo"   -> evaluateMlPriceScenario (avaliação direta já existente)
cupomReais    = precoTabela - precoFinal
cupomPercent  = cupomReais / precoTabela * 100
```

Se `precoFinal >= precoTabela` (o alvo não representa desconto nenhum), não há
cupom a calcular — mostrar aviso em vez de um valor negativo.

### UI

Bloco expansível por linha na tabela de resultados ML (`PricingDecisionTable.tsx`),
no mesmo padrão do `ProductSimulator` que já existe ali (mesmo arquivo, função
já usada pra simulação de preço manual por produto). Um toggle "Preço alvo" /
"Margem alvo" troca qual input aparece. Resultado mostra cupom em R$ e em %,
lado a lado.

### Persistência

Nenhuma. Simulação ao vivo, mesmo padrão do "Comissão de afiliado %" do
TikTok (`components/TikTokPricingTable.tsx`) — não grava em
`PricingProductResult`, não entra no export Bling, sem migration.

### Erros

Reaproveita os casos que `evaluateMlPriceScenario`/`calculateMlPricingScenario`
já tratam (cotação indisponível, frete grátis obrigatório, sem convergência) —
mesma mensagem de "cotação incompleta" que o simulador já usa hoje.

### Testes

Nenhum teste dedicado novo — composição de funções já testadas. A única
função nova (`cupomReais = precoTabela - precoFinal`) é pequena demais pra
justificar teste próprio.

---

## Feature 2 — Modo de geração "por preço manual"

### Objetivo

Hoje "Regras desta rodada" só aceita margem desejada (%); o preço de cada
produto é CALCULADO a partir dela. O pedido é um segundo modo de geração em
lote de primeira classe onde o usuário digita o preço de venda de cada
produto manualmente, e o sistema roda a geração a partir desses preços
(calcula taxas/frete/margem resultante, em vez de resolver o preço a partir
da margem).

### Escopo confirmado

Os três marketplaces: Mercado Livre, TikTok Shop e Shopee — mesmo padrão de
painel "Regras desta rodada" com margem %, então o mesmo toggle é adicionado
aos três.

### UI (`MlPricingPanel`, `TikTokPricingPanel`, `ShopeePricingPanel`)

- Toggle "Por margem" / "Por preço manual" ao lado do campo "Margem %".
- Em "Por preço manual": o campo "Margem %" some; aparece uma grade nova
  abaixo das regras (produto / custo / preço editável), pré-populada com o
  preço atualmente sugerido/anunciado de cada produto (fallback pro preço
  atual do produto se nunca foi precificado). Usuário ajusta o que quiser
  antes de gerar; as outras regras (imposto, encargo extra, reputação, tipo
  de envio) continuam valendo normalmente.
- "Gerar precificação" envia `mode: "manual"` e um mapa
  `{ productReviewId: precoInformado }` em vez de `marginPercent`.

### Backend (`generate-ml-prices`, `generate-tiktok-prices`, `generate-shopee-prices`)

- Cada rota aceita `mode: "margin" | "manual"` (default `"margin"`, mantém
  compatibilidade com o comportamento atual).
- Em `"manual"`, por produto: em vez de resolver o preço a partir da margem,
  chama a função "avaliar dado o preço" que já existe para os três
  marketplaces e já é usada hoje no fluxo de revalidação de aprovação
  (`lib/marketplace-pricing.ts`): `evaluateMlPriceScenario`,
  `evaluateShopeePrice`, `evaluateTikTokPrice`. Nenhum motor de cálculo novo.
- Resto do pipeline inalterado: mesma `PricingRun`/`PricingProductResult`,
  mesma tabela de revisão/aprovação, mesmo polling de progresso.
- Produto sem preço manual informado (campo vazio) grava
  `status: "error"` com mensagem clara, no mesmo padrão de "sem custo válido"
  que já existe hoje.

### Dados

Nenhuma migration. `mode` é só um parâmetro de execução da rodada, não
persistido no schema. `desiredMarginPercent` no resultado fica `null` no modo
manual — já é um valor válido hoje (produtos sem cotação completa também
gravam `null`).

### Erros

Preço manual inválido (vazio, ≤ 0, não numérico) bloqueia o botão "Gerar" no
client com mensagem inline, igual à validação que já existe para os campos de
regra da rodada.

### Testes

Mínimo: um teste de integração por marketplace cobrindo a rota escolher o
modo certo (`manual` vs `margin`), reaproveitando o setup que os testes de
rota existentes já têm (`tests/generate-ml-prices-route.test.ts`,
`tests/generate-tiktok-prices-route.test.ts`,
`tests/generate-shopee-prices-route.test.ts`). Sem suíte nova de cálculo — as
funções de avaliação usadas já têm cobertura própria.
