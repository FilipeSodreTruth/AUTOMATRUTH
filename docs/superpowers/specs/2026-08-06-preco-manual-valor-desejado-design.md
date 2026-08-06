# Modo "valor desejado" na precificação manual (ML, TikTok, Shopee, planilha avulsa)

## Objetivo

Hoje, o "modo manual" da precificação (Mercado Livre, TikTok Shop, Shopee) pede
pro usuário digitar o **preço de venda final**, e só calcula taxas/recebível a
partir dele — um cálculo direto, de mão única. Na prática o usuário não quer
digitar o preço de venda: ele quer digitar **quanto quer receber líquido**
("quero receber 44 reais") e deixar o sistema calcular qual preço de venda
atinge esse recebível, depois de descontar taxa do marketplace, frete,
imposto e taxa extra. Hoje ele faz essa "conta ao contrário" na mão antes de
digitar — o pedido é automatizar exatamente essa conta.

Dois problemas relacionados, encontrados durante a investigação desta sessão,
entram no mesmo pacote:

1. **Bug de bloqueio de categoria**: `app/api/pricing/results/[id]/category/route.ts`
   exige incondicionalmente `result.cost != null && result.cost > 0` pra
   confirmar categoria de um resultado ML — mesmo em resultados de modo
   manual, onde custo nunca foi necessário pra nada relacionado a
   categoria/preço (só pra métricas de lucro, que já são opcionais desde a
   sessão anterior). Isso trava a confirmação de categoria de qualquer
   produto sem custo, incluindo os que acabaram de ganhar suporte a "sem
   custo" na sessão anterior.
2. **Paridade na planilha avulsa**: o fluxo de precificação avulsa (sem
   projeto, `/precificacao`, formulário `PricingImportForm` → rota
   `app/api/pricing/process`) hoje **não tem nenhum conceito de preço
   manual** — só faz precificação por margem (sempre convergência,
   `calculateMlPricingScenario`). Esse fluxo é exclusivamente Mercado Livre
   (não existe TikTok/Shopee nele) e precisa ganhar o mesmo toggle
   margem/valor-desejado que o fluxo de projeto.

## Escopo confirmado com o usuário

- O modo manual é **totalmente redefinido** — não coexiste com o
  comportamento antigo ("digite o preço de venda"). Não existe mais um jeito
  de digitar o preço de venda final diretamente na etapa de geração.
- A **tabela de resultado pós-geração** (TikTok/Shopee/ML, edição ao vivo de
  preço com recálculo instantâneo de taxas/recebível) **não muda** — continua
  editando o preço de venda diretamente ali, como já é hoje. É uma ferramenta
  de "e se eu vender por X" sobre um resultado já gerado, independente de como
  o preço foi gerado.
- Vale pros 3 marketplaces (ML, TikTok, Shopee) e pra planilha avulsa
  (só ML, já que é o único marketplace que esse fluxo suporta).
- Custo continua totalmente opcional em modo "valor desejado" — nunca é usado
  no cálculo do preço, só (quando presente) pra mostrar lucro/margem
  informativos, igual ao que já foi implementado na sessão anterior.
- Quando o valor desejado não é atingível (preço resultante seria negativo,
  ou taxas nunca fecham a conta pra nenhum preço razoável), o produto vira
  erro nessa rodada com mensagem clara — mesmo padrão já usado hoje pro modo
  margem quando a convergência falha.
- Reconfirmação de categoria em resultado de modo "valor desejado": recalcula
  taxas pra nova categoria **mantendo o preço já gerado** (mesmo padrão já
  usado hoje pro modo manual atual) — não re-resolve pra bater de novo com o
  valor líquido original. Decisão explícita: evita precisar de uma coluna
  nova no banco (`desiredNetReceivable`) e migration só pra esse caso raro
  (reconfirmar categoria depois de já ter gerado é incomum).

## Abordagem técnica

### Mercado Livre — generalizar o loop de convergência existente

O "modo margem" do ML já resolve preço a partir de um alvo via um loop de
convergência de ponto fixo (`calculateMlPricingScenario`,
`lib/ml-pricing-scenarios.ts:85-159`, até 24 iterações) — necessário porque
taxa de comissão e custo de frete do ML vêm de uma cotação oficial externa
por tentativa de preço, não são fórmula fechada. O "modo valor desejado"
precisa da mesma estrutura de loop, só trocando:
- **critério de parada**: de "margem% ≥ alvo" (`meetsDesiredMargin`) pra
  "recebível líquido ≥ alvo" (equivalente, protegendo o piso — nunca deixa o
  vendedor receber menos que o valor digitado, só possivelmente um pouco a
  mais por causa de arredondamento em centavos).
- **fórmula do próximo preço candidato**: de
  `cost + fee(price) + shipping(price) + tax(price) + extra(price) + price*margem%`
  pra `alvo + fee(price) + shipping(price) + tax(price) + extra(price)` (sem
  o termo `price*margem%`, já que o alvo agora é um valor fixo, não
  proporcional ao preço).

Em vez de duplicar as ~75 linhas de convergência + detecção de ciclo, extraio
o núcleo do loop (iteração, chamada à cotação oficial, detecção de ciclo,
fase de "subir 1 centavo até bater o piso") pra uma função interna
compartilhada, parametrizada por "próximo preço candidato" e "critério de
parada atingido". `calculateMlPricingScenario` (modo margem, já existente)
vira um wrapper fino sobre esse núcleo — mesma assinatura pública, mesmo
comportamento, risco mínimo de regressão (coberto por teste). Uma nova
função pública, `calculateMlPricingScenarioForReceivable`, é outro wrapper
fino sobre o mesmo núcleo, com o critério/fórmula do valor desejado.

Motivo de generalizar em vez de duplicar (decisão já validada com o
usuário): as duas variantes calculam a MESMA cotação do ML, só com objetivos
de parada diferentes — duplicar aumenta o risco de uma correção futura na
lógica de cotação/detecção de ciclo ser aplicada só numa cópia.

Em `lib/ml-pricing-result-matrix.ts`, ganho uma função `receivableMlPricingMatrix`
espelhando `quoteMlPricingMatrix` (mesmas 4 combinações listingType×frete,
mesma seleção do cenário preferido via `selectPreferredScenario`), só
chamando `calculateMlPricingScenarioForReceivable` em vez de
`calculateMlPricingScenario` em cada combinação.

### TikTok Shop e Shopee — fórmula fechada, sem convergência

Diferente do ML, as taxas do TikTok e Shopee são fórmulas puras (sem chamada
externa) — `findMinimumTikTokPrice`/`findMinimumShopeePrice` já resolvem
preço a partir de uma margem alvo usando busca por faixa de taxa +
inequação linear fechada (sem loop, sem rede). Ganho uma função irmã em cada
arquivo (`findTikTokPriceForReceivable`, `findShopeePriceForReceivable`)
reaproveitando a mesma estrutura de busca por faixas
(`SEARCH_BANDS`/`findCandidateInBand`/`scanForCandidate`), só trocando a
inequação de "margem ≥ alvo" (`meetsTarget` hoje) por "recebível ≥ alvo".
Como a caixa de acerto de arredondamento (`necessaryNumerator`/`slope`) hoje
é derivada especificamente da álgebra de margem, essa parte é recalculada
pra receivable (não é reaproveitável 1:1) — mas a MOLDURA (varrer faixas da
mais barata pra mais cara, achar o menor preço que bate o critério) é
idêntica, só o critério muda.

### Rotas de geração (ML, TikTok, Shopee) — branch do modo manual

`generate-ml-prices/route.ts`, `generate-tiktok-prices/route.ts`,
`generate-shopee-prices/route.ts`: o branch `mode === "manual"` passa a
chamar as novas funções de resolução por valor desejado (`evaluateMlPricingMatrix`
é substituída por `receivableMlPricingMatrix` no caso do ML;
`evaluateTikTokPrice`/`evaluateShopeePrice` são substituídas por
`findTikTokPriceForReceivable`/`findShopeePriceForReceivable`). O valor
digitado pelo usuário (hoje `manualPrices`, mapa productId→número, mesma
forma de dado, campo de payload sem mudança de nome pra minimizar
superfície de mudança) passa a significar "valor líquido desejado" em vez
de "preço de venda". Quando o alvo não é atingível, o produto vira
`status: "error"` na rodada com mensagem clara (ex.: "Não foi possível
atingir o valor líquido desejado de R$ X para este produto."), mesmo padrão
já usado hoje pra falha de convergência de margem.

### `app/api/pricing/results/[id]/category/route.ts` — remove a exigência de custo

A checagem `if (result.cost == null || result.cost <= 0) { ... 422 ... }`
(linhas 101-106) é removida — confirmação de categoria nunca precisou de
custo pra nada (categoria/preço/taxas), só métricas de lucro opcionais que
já toleram `null`. Sem condicionar a modo: essa exigência nunca deveria ter
existido ali, pra nenhum modo.

O branch `isManualPriceResult` existente (linhas 130-160), que hoje
recalcula taxas pra nova categoria mantendo `result.suggestedPrice` fixo (em
vez de tentar reconvergir), continua exatamente como está — já implementa a
decisão confirmada acima ("mantém o preço, só recalcula taxas").

### UI — rótulos

"Preço manual" vira **"Valor desejado (líquido)"** — texto exato a usar em:
`components/ManualPriceGrid.tsx` (cabeçalho da coluna de entrada, hoje
"Preço manual"), `components/MlPricingPanel.tsx`/`TikTokPricingPanel.tsx`/
`ShopeePricingPanel.tsx` (rótulo do toggle, hoje "Por preço manual" →
**"Por valor desejado"**; mensagens de validação, hoje "Preço manual
inválido para..."/"Nenhum preço manual válido informado." →
**"Valor desejado inválido para..."**/**"Nenhum valor desejado válido
informado."**). Nomes internos de variável/função/campo de payload (`mode:
"manual"`, `manualPrices`, `buildManualPricesPayload`) **não mudam** — só a
copy visível ao usuário.

### Planilha avulsa — mesmo toggle, reaproveitando o motor do ML

`components/PricingImportForm.tsx` ganha um toggle margem/valor-desejado
igual aos painéis de projeto (hoje só tem campo "Margem desejada %", rótulo
"Por valor desejado" pro toggle, mesma copy usada nos painéis de projeto).
Quando "valor desejado" é escolhido, cada linha enviada pra
`/api/pricing/process` carrega um novo campo de linha,
**`"Valor Líquido Desejado"`** (nome de coluna, seguindo a convenção Title
Case já usada pelas colunas existentes desse fluxo, ex. "Margem desejada %",
"Preço Atual" — distinto do rótulo de UI "Valor desejado (líquido)" usado
nos outros 3 painéis, mas representando o mesmo conceito), em vez de
`"Margem desejada %"`.

Em `lib/pricing-engine.ts`, `normalizePricingRow` ganha a leitura desse novo
campo (`desiredNetReceivable: parseBrazilianNumber(row["Valor Líquido
Desejado"] ?? row["Valor liquido desejado"])`, tolerando variação de acento
como as demais colunas). Dentro de `calculatePricingForRow`: quando
`normalized.desiredNetReceivable != null`, chama
`calculateMlPricingScenarioForReceivable` (com o mesmo padrão de fallback
pra frete grátis obrigatório que o caminho de margem já usa) em vez de
`calculateMlPricingScenario`; sem esse campo (nenhum cliente antigo manda
esse campo — comportamento atual intocado), continua igual a hoje, sempre
margem. Cost passa a ser automaticamente opcional (`allowMissingCost`
implícito) sempre que `desiredNetReceivable != null` — o chamador não
precisa lembrar de passar essa flag separadamente; e continua obrigatório
no modo margem, como hoje (regra de negócio inalterada nesse caso).

Não mexo em upload/parse de planilha, nem em qualquer outra parte do
formulário além do toggle novo e do campo de valor desejado ao lado do
campo de margem já existente.

## Testes

- `lib/ml-pricing-scenarios.ts`: teste de que `calculateMlPricingScenario`
  (margem) continua idêntico após a generalização do núcleo (regressão) +
  testes novos pra `calculateMlPricingScenarioForReceivable` (caso feliz:
  preço resolvido cujo recebível recalculado bate com o alvo; alvo
  inatingível: erro claro sem preço fantasma; ciclo detectado: mesmo
  comportamento do modo margem).
- `lib/tiktok-pricing.ts`/`lib/shopee-pricing.ts`: testes pra
  `findTikTokPriceForReceivable`/`findShopeePriceForReceivable` (caso feliz,
  alvo inatingível) + regressão de que `findMinimumTikTokPrice`/
  `findMinimumShopeePrice` (margem) continuam intocadas.
- As 3 rotas de geração: teste de que modo manual agora produz preço/taxas
  reais batendo com o valor desejado (não mais "usa o valor digitado como
  preço final"); modo margem continua idêntico (regressão).
- `app/api/pricing/results/[id]/category/route.ts`: teste de que confirmar
  categoria funciona sem custo, pra ambos os modos.
- Planilha avulsa (`lib/pricing-engine.ts`/`app/api/pricing/process/route.ts`):
  teste de que informar valor desejado resolve preço sem exigir custo;
  omitir o campo continua sendo margem, exigindo custo (regressão do
  comportamento atual).
- UI: sem teste de componente dedicado (mesma decisão já tomada na sessão
  anterior — sem infraestrutura de teste de componente `.tsx` no repo) além
  do que os testes de integração de painel já existentes (`tests/pricing-marketplace-ui.test.ts`)
  cobrirem incidentalmente ao terem seus textos atualizados.

## Fora do escopo desta sessão

- Migration nova pra persistir o valor líquido desejado original (decisão
  explícita: reconfirmação de categoria mantém o preço, não re-resolve).
- Qualquer mudança na edição ao vivo de preço na tabela de resultado
  pós-geração (continua editando preço de venda, não valor desejado).
- TikTok/Shopee na planilha avulsa (esse fluxo é e continua sendo exclusivo
  do Mercado Livre).
- Upload/parse da planilha em si, ou qualquer campo do formulário de
  planilha avulsa além do toggle novo.
