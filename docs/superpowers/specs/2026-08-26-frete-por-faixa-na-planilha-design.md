# Frete e taxa fixa por faixa de preço na planilha (candidato A)

## Contexto

A planilha de precificação (`lib/pricing-sheet.ts`, spec de 2026-08-26) recalcula
margem quando o cliente muda o preço, mas congela **frete** e **taxa fixa** nos
valores da cotação. No Mercado Livre os dois mudam de faixa conforme o preço, e
isso já produziu um número errado e acionável em produção:

> Projeto Fellas, HATBRAND, preço R$ 150,46, margem desejada 15%. A coluna
> "Preço p/ margem desejada" mostra **R$ 146,39** — mas o motor tinha acabado de
> provar que nenhum preço abaixo de R$ 150 atinge 15%, porque abaixo desse
> degrau o frete sobe de R$ 21,35 para ~R$ 24,96. A margem real a R$ 146,39
> seria ~12,5%.

## O que a investigação achou

**Não existe tabela de faixas para consultar.** As duas cotações são por preço:

| o quê | chamada | o que volta |
|---|---|---|
| frete | `GET /users/{id}/shipping_options/free` com `item_price` | `coverage.all_country.list_cost` |
| comissão | `GET /sites/MLB/listing_prices` com `price` | `sale_fee_amount`, `percentage_fee`, `fixed_fee` |

Cada chamada responde para **um** preço. A versão original do candidato A (aba
`Regras` com a tabela de faixas do ML) não é implementável.

**Mas a convergência já cota vários preços e joga fora.** `convergeMlPricingScenario`
(`lib/ml-pricing-scenarios.ts`) itera até 24 vezes; nos bonés do Fellas caminhou
por ~10 preços entre R$ 147,77 e R$ 169 — incluindo os dois lados do degrau de
R$ 150. Hoje `latest` é sobrescrito a cada iteração e só o último ponto sobrevive.

## Escopo confirmado com o usuário

- Aproveitar **só** as cotações que a convergência já fez. **Zero chamadas novas
  ao ML**, nenhuma migration.
- Vale só para a aba **Mercado Livre**: Shopee e TikTok não passam por
  convergência e o `rawMarketplaceFee` deles guarda outra coisa (o breakdown de
  taxa). As duas abas seguem como estão.

## Abordagem técnica

### 1. Motor: guardar o caminho da convergência

`convergeMlPricingScenario` acumula, a cada iteração,
`{ price, saleFeeAmount, fixedFeeAmount, shippingCostAmount }` — só os pontos com
cotação completa. No retorno (são ~5 pontos de saída), um helper `withQuotePath`
reescreve `quoteMetadata` acrescentando `path`.

`quoteMetadata` já é `String` com `{request, quote}` em `PricingListingScenario`
e é copiado para `PricingProductResult.rawMarketplaceFee` pela rota
(`generate-ml-prices/route.ts`) — logo **não há mudança de schema**. Custo de
armazenamento: ~10 a 24 pontos, ~1,5 KB por cenário.

### 2. Do caminho para segmentos

Ordena os pontos por preço, remove repetidos, e agrupa pontos **consecutivos com
a mesma tripla** (frete, taxa fixa, comissão%) — a comissão comparada com 4 casas,
porque o ML arredonda a taxa em centavos e 12,4967% e 12,5016% são a mesma faixa.

> **Correção de 2026-08-26**: a primeira versão agrupava só por (taxa fixa,
> frete), assumindo que a comissão% era propriedade da categoria. O HATBRAND do
> Fellas provou o contrário: o Premium cobra **12,5% a partir de ~R$153,10 e
> 16,5% abaixo disso**, com o frete igual (R$21,35) nos dois lados. Com a
> comissão fora do agrupamento, o produto saía com uma faixa só e o preço-alvo
> prometia R$146,39 — um preço onde a comissão já é 16,5%. Com ela dentro, o
> alvo passa a dar R$153,10, o mesmo que o motor convergiu.

Cada grupo vira um segmento
`{ threshold, shipping, fixedFee, commissionRate }`, onde `threshold` é o menor
preço cotado do grupo. O primeiro segmento tem `threshold = 0`.

No Fellas isso dá **dois** segmentos: `{0, 24.96}` e `{150.46, 21.35}`.

**A fronteira é confirmada, não estimada** (mudou em 2026-08-26). Quando o
caminho mostra um degrau, o motor cota **o preço redondo dentro da janela e o
centavo anterior** — dois pontos que provam onde o ML troca de faixa — e junta os
dois ao caminho. O resto do sistema não muda: a planilha continua derivando as
faixas do caminho, só que agora com a fronteira exata.

> **Por que deixou de ser estimativa.** A primeira versão usava o menor preço do
> segmento de cima como fronteira. Na BMC (Bermuda, MLB188064, Clássico) a
> convergência cotou R$ 158,52 a 12% e R$ 148,76 a 14%: quase R$ 10 de janela. A
> fronteira real é **R$ 150,00** — confirmado ao vivo na API: R$ 149,99 dá 14% e
> frete R$ 19,05; R$ 150,00 dá 12% e frete R$ 21,35. Com o extremo conservador, a
> planilha mostrava 14% a R$ 150,84 enquanto a tela mostrava 12%, e a tela é a
> referência. As faixas do ML são valores redondos (R$ 79, R$ 150), então o
> candidato é o número mais redondo da janela; se a cotação não confirmar, a
> janela fica como estava.
>
> Custo: **2 cotações a mais, só nos produtos que têm degrau** (teto de 3
> fronteiras por cenário). Produto sem degrau não gasta nada.

### 3. Planilha: colunas que reagem ao degrau

Com **um** segmento, nada muda: as células continuam sendo números (é o caso da
maioria dos produtos, que não cruzaram degrau nenhum).

Com dois ou mais, `Taxa fixa` (E), `Frete` (F) e `Comissão` (D) viram uma cadeia
de `IF` legível na própria linha, sem aba auxiliar e sem lookup entre abas:

```
=IF($J3>=150.46,21.35,24.96)
```

A cadeia só é emitida para a coluna cujo valor **realmente varia** entre os
segmentos — comissão% costuma ser constante e continua número.

### 4. A coluna "Preço p/ margem desejada" (P) precisa resolver o degrau

Hoje P usa o frete cotado no preço atual, e é daí que vem o erro. Com os
segmentos dá para resolver exato, sem iteração.

Dentro de um segmento a margem cresce com o preço, então para cada segmento `k`
existe um preço `Pk` que fecha a margem alvo:

```
Pk = (custo + taxaFixa_k + extraFixo + frete_k) / (1 − comissão_k − imposto − extras − margemDesejada)
```

O candidato do segmento `k` é `Pk` limitado ao próprio segmento; se `Pk` cai
acima do teto do segmento, aquele segmento não tem solução:

```
candidato_k = IF(Pk < T_{k+1}, MAX(Pk, T_k), 9E99)      // último segmento: MAX(Pn, Tn)
P           = MIN(candidato_1, ..., candidato_n)
```

Conferindo no Fellas: `P1 = (76+24.96)/0,665 = 151,82`, que não é menor que
`T2 = 150,46` → sem solução no segmento de baixo. `P2 = (76+21,35)/0,665 =
146,39` → `MAX(146,39; 150,46) = 150,46`. **R$ 150,46 — exatamente o que o motor
convergiu.**

Com um segmento só, a fórmula degenera na atual e nada muda.

### 5. Faixa de aviso

Uma frase a mais: frete e taxa fixa agora acompanham a faixa de preço **dentro do
intervalo que foi cotado**; fora dele voltam a ser o valor congelado da ponta
mais próxima.

## Testes

Um por invariante que quebra de verdade:

- caminho → segmentos: pontos consecutivos iguais viram um segmento só; o
  `threshold` é o menor preço do grupo;
- caminho com um valor só → colunas continuam números, sem `IF` (não regride a
  planilha da maioria dos produtos);
- regressão Fellas, com os pontos reais dos dois lados do degrau: `F` vira a
  cadeia certa e `P` resulta **150,46**, o mesmo número que o motor convergiu —
  é o teste que amarra planilha e motor;
- motor: `quoteMetadata` do cenário devolvido contém o `path` com os preços
  visitados, e o `{request, quote}` que já existia continua intacto.

Verificação manual (sem infra para isso): abrir o `.xlsx` e conferir que mudar o
preço para os dois lados do degrau troca o frete na tela do Excel.

## Fora do escopo

- Cotar preços extras de propósito para alargar a faixa (foi considerado e
  recusado: ~30% mais chamadas por produto).
- Descobrir o degrau exato por busca binária.
- Levar isso para Shopee/TikTok.
- Qualquer mudança de schema.
