# Simulador de produto de teste na precificação (ML/TikTok/Shopee)

## Objetivo

Hoje, pra saber o preço de venda de um produto novo (peso, dimensão, custo,
categoria ainda não cadastrados em nenhum `ProductReview`), o único jeito é
importar o produto de verdade pro projeto. O pedido: um simulador rápido em
cada um dos 3 painéis de precificação (ML, TikTok Shop, Shopee) — preenche o
mínimo necessário (custo, peso/dimensão/categoria quando o marketplace usa
isso, e as taxas), clica simular, vê o preço de venda calculado, sem criar
nenhum produto real nem gravar nada no banco.

## Escopo confirmado com o usuário

- **Nada é persistido.** Cada simulação é um cálculo isolado, ephemeral —
  fecha o modal e some. Sem tabela nova, sem histórico.
- **Local na UI**: um botão "Simular produto" em cada painel
  (`MlPricingPanel`/`TikTokPricingPanel`/`ShopeePricingPanel`), ao lado do
  botão "Gerar precificação", abre um **modal** com o formulário e o
  resultado — sem sair da página de precificação nem misturar com a grade
  de produtos reais.
- **Campos por marketplace: só o que cada um realmente usa no cálculo**
  (confirmado investigando o motor de cada um — ver "Investigação técnica"
  abaixo). ML pede categoria+peso+dimensão porque afetam comissão e frete
  de verdade; TikTok e Shopee não pedem, porque peso/dimensão/categoria não
  entram no cálculo desses dois hoje.
- **Só modo margem** (não replica o toggle margem/valor-desejado dos
  painéis reais) — cobre o caso de uso principal (testar produto novo sem
  ainda saber o preço-alvo).
- **Campos de imposto/encargo extra sempre começam em branco/zerado** no
  modal — não herdam o que está preenchido no formulário "Regras desta
  rodada" do painel. O modal é 100% independente.
- **3 componentes espelhados** (`MlSimulateProductModal.tsx`,
  `TikTokSimulateProductModal.tsx`, `ShopeeSimulateProductModal.tsx`), não
  um componente genérico único — segue o padrão já estabelecido no projeto
  de arquivos espelhados por marketplace (CLAUDE.md, seção "Convenções").

## Investigação técnica (motor de cálculo hoje)

- **Mercado Livre**: `lib/pricing-engine.ts` → `lib/ml-pricing-scenarios.ts`
  → `lib/ml-official-pricing-quote.ts`. A comissão (`sale_fee_amount`) e o
  frete (`shipping_options/free`) vêm de chamadas reais à API oficial do
  ML, e **variam de fato por categoria** (`category_id` é enviado pra
  `GET /sites/MLB/listing_prices`) e por peso/dimensão faturável. Peso,
  altura, largura, comprimento e categoria são obrigatórios pra cotação
  rodar (`missingInputContext`, `lib/ml-pricing-scenarios.ts:327-333`).
  Confirmado: a cotação **não depende de nenhum `ProductReview` real nem
  anúncio publicado** — roda com valores arbitrários, desde que a conta
  ML esteja OAuth-conectada (`ML_QUOTE_USER_ID` é só o usuário técnico do
  caminho de cotação).
- **TikTok Shop**: `lib/tiktok-pricing.ts` — cálculo 100% local/aritmético
  (bandas de preço fixas), sem chamada de rede. Comissão é função só da
  faixa de preço do item (comentário explícito no código: "sem variação
  por categoria confirmada"). Peso/dimensão/categoria não são lidos em
  lugar nenhum do pipeline de geração.
- **Shopee**: `lib/shopee-pricing.ts` — mesmo padrão local/aritmético.
  Comissão é função de faixa de preço + `sellerType` (CNPJ/CPF), que é
  config **de projeto**, não de produto. Peso/dimensão/categoria também
  não são lidos.
- Rótulos e formatação de resultado a reaproveitar (não inventar novos):
  `ProductSimulator` dentro de `components/PricingDecisionTable.tsx`
  ("Comissão ML", "Custo dos Envios ML", "Você recebe", "Lucro líquido",
  "Margem", `feeLabel`, `listingTypePresentation`,
  `unavailableScenarioMessage`) pro ML; `TikTokPricingTable.tsx`/
  `ShopeePricingTable.tsx` ("Preço recomendado", "Taxas", "Você recebe",
  "Lucro", "Margem", `moneyFromCents`, `percentFromBps`) pros outros dois.
- Existe já uma tela de busca manual de categoria ML por texto:
  `components/pricing/MlCategoryConfirmation.tsx`, chamando
  `searchMlCategorySuggestions()` (`lib/ml-pricing-category.ts:268-302`,
  endpoint ML `/sites/MLB/domain_discovery/search`) — mesmo mecanismo que
  o simulador vai reaproveitar, só que sem depender de um `PricingResult`
  existente.

## Arquitetura

### 1. Endpoint de busca de categoria (novo, compartilhado)

`app/api/ml/category-search/route.ts` (`POST`) — wrapper fino em torno de
`searchMlCategorySuggestions(query)`. Exige sessão autenticada
(`getSessionUser()`), sem checagem de projeto (busca genérica no catálogo
ML, igual à busca já feita hoje em `MlCategoryConfirmation`). Body:
`{ query: string }`. Resposta:
`{ ok: true, suggestions: [{ categoryId, categoryName }] }` (até 3
sugestões, mesmo formato que `searchMlCategorySuggestions` já retorna).

### 2. Rota de simulação — Mercado Livre

`app/api/projects/[id]/simulate-ml-price/route.ts` (`POST`). Autenticada +
checagem de acesso ao projeto (mesmo padrão de `generate-ml-prices`).

Body esperado:
```ts
{
  cost: string;              // formato BR, ex "59,90"
  weightG: string;
  heightCm: string;
  widthCm: string;
  lengthCm: string;
  categoryId: string;
  categoryName: string;
  listingTypeId: "gold_special" | "gold_pro";  // default "gold_special" no form
  buyerFreeShipping: boolean;                   // default false no form
  sellerReputation: "verde" | "amarelo" | "laranja_vermelho"; // default "verde"
  marginPercent: string;
  taxPercent: string;
  extraPercent: string;
  extraFixedFee: string;
}
```

Validação (400 + `{ok:false, error}` se falhar): `cost`, `weightG`,
`heightCm`, `widthCm`, `lengthCm` parseiam via `parseBrazilianNumber` e são
`> 0`; `categoryId` não-vazio; `marginPercent`/`taxPercent`/`extraPercent`
parseiam e são `>= 0`.

Antes de chamar a cotação, checa `getMlConnectionStatus()`
(`lib/meli-client.ts`) — se não conectado, retorna
`{ ok: false, error: "Mercado Livre não conectado. Conecte em /settings antes de simular." }`
(400), em vez de deixar a chamada à API do ML falhar com erro genérico.

Chama **diretamente** `calculateMlPricingScenario` (`lib/ml-pricing-scenarios.ts:95`)
— não passa pelo pipeline completo (`calculatePricingForRow`), que busca
categoria automática e concorrentes reais via API do ML (desnecessário
aqui, já que a categoria vem escolhida manualmente na busca por texto):

```ts
const scenario = await calculateMlPricingScenario({
  categoryId,
  listingTypeId,
  cost,
  taxPercent,
  extraPercent,
  extraFixedFee,
  buyerFreeShipping,
  dimensions: { heightCm, widthCm, lengthCm, weightG },
  sellerReputation,
  initialPrice: Math.max(cost * 2, 10), // mesma heurística de lib/pricing-engine.ts:114-115
  desiredMarginPercent: marginPercent
});
```

Resposta: `{ ok: true, scenario }` — devolve o `CalculatedMlPricingScenario`
inteiro (`suggestedPrice`, `saleFeeAmount`, `percentageFee`,
`fixedFeeAmount`, `shippingCostAmount`, `netReceivable`, `netProfit`,
`netMarginPercent`, `quoteConfidence`, `missingContext`, etc.) — o modal
formata os campos reaproveitando os rótulos de `ProductSimulator`.

### 3. Rota de simulação — TikTok Shop

`app/api/projects/[id]/simulate-tiktok-price/route.ts` (`POST`). Body:
`{ cost, marginPercent, taxPercent, extraPercent, extraFixedFee }` (todos
string, formato BR). Validação: `cost` e `marginPercent` `> 0`,
`taxPercent`/`extraPercent`/`extraFixedFee` `>= 0`.

Converte pra centavos/bps e chama `findMinimumTikTokPrice`
(`lib/tiktok-pricing.ts:139`) direto:

```ts
const scenario = findMinimumTikTokPrice({
  costCents: Math.round(cost * 100),
  desiredMarginBps: Math.round(marginPercent * 100),
  taxBps: Math.round(taxPercent * 100),
  extraPercentBps: Math.round(extraPercent * 100),
  extraFixedCents: Math.round(extraFixedFee * 100)
});
```

`findMinimumTikTokPrice` lança `RangeError` se a margem for inalcançável —
capturado e devolvido como `{ ok: false, error: error.message }` (400).
Resposta de sucesso: `{ ok: true, scenario }` (`TikTokScenario` inteiro).

### 4. Rota de simulação — Shopee

`app/api/projects/[id]/simulate-shopee-price/route.ts` (`POST`). Mesmo
padrão do TikTok, com `sellerType` opcional no body
(`"cnpj" | "cpf_under_450" | "cpf_over_450"`) — se ausente, busca o
`ProjectMarketplaceConfig.sellerType` do projeto (mesma fonte que
`ShopeePricingPanel` já usa) como default, mas o campo no modal é sempre
editável.

```ts
const scenario = findMinimumShopeePrice({
  costCents: Math.round(cost * 100),
  sellerType,
  desiredMarginBps: Math.round(marginPercent * 100),
  taxBps: Math.round(taxPercent * 100),
  extraPercentBps: Math.round(extraPercent * 100),
  extraFixedCents: Math.round(extraFixedFee * 100)
});
```

Mesmo tratamento de `RangeError` do TikTok. Resposta: `{ ok: true, scenario }`
(`ShopeeScenario` inteiro).

### 5. Componentes de UI

`MlSimulateProductModal.tsx` / `TikTokSimulateProductModal.tsx` /
`ShopeeSimulateProductModal.tsx` — cada um: botão "Simular produto" (abre
modal), formulário próprio, chamada `fetch` pra sua rota, exibição do
resultado reaproveitando os rótulos/formatação já mapeados na investigação
técnica acima. Campo "Nome do produto" é opcional, só rótulo (não entra em
nenhum cálculo, ajuda o usuário a lembrar o que estava testando).

`MlSimulateProductModal` inclui o campo de busca de categoria (mesmo
padrão visual de `MlCategoryConfirmation`: input de texto + botão
"Buscar" + até 3 sugestões em radio) chamando o endpoint novo
`/api/ml/category-search`.

## Testes

- `tests/ml-category-search-route.test.ts`: sessão exigida, busca com
  sucesso (mock de `searchMlCategorySuggestions`), query vazia rejeitada.
- `tests/simulate-ml-price-route.test.ts`: caminho feliz (mock de
  `calculateMlPricingScenario`); validação de custo/peso/dimensão/
  categoria ausente ou inválida; ML não conectado retorna erro amigável
  sem chamar `calculateMlPricingScenario`.
- `tests/simulate-tiktok-price-route.test.ts`: caminho feliz; validação de
  custo/margem; margem inalcançável (`RangeError`) vira 400.
- `tests/simulate-shopee-price-route.test.ts`: caminho feliz com
  `sellerType` explícito no body; caminho feliz sem `sellerType` (usa o do
  `ProjectMarketplaceConfig`); mesma validação de custo/margem/RangeError
  do TikTok.
- Sem teste de componente `.tsx` pros 3 modais (mesma decisão já
  confirmada nesta sessão: sem infraestrutura de teste de componente no
  repo) — cobertura via `tsc --noEmit` e checagem manual em navegador.

## Fora do escopo desta sessão

- Modo "valor líquido desejado" no simulador (só margem).
- Persistência/histórico de simulações.
- Herdar valores de imposto/encargo do painel de regras (sempre em
  branco).
- Qualquer mudança nas rotas de geração em lote existentes
  (`generate-ml-prices`/`generate-tiktok-prices`/`generate-shopee-prices`)
  — o simulador é um caminho novo e paralelo, não toca nelas.
- Editar `pricingListingTypeId`/`pricingBuyerFreeShipping` de um produto
  real (esses campos existem no schema mas não têm UI de escrita hoje,
  conforme investigado — fora do escopo, o simulador só usa esses valores
  como input efêmero, nunca grava em `ProductReview`).
