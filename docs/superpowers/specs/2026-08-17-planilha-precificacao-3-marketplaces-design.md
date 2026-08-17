# Planilha de precificação unificada (3 marketplaces)

## Objetivo

Hoje só existe um botão "Baixar planilha com Preço ML" (`components/MlPricingPanel.tsx`),
que baixa um CSV só de Mercado Livre, sem margem nem quanto o vendedor recebe -
só preço/comissão/concorrência. Não existe nada parecido pra Shopee/TikTok
Shop. A ideia é um único botão, presente nos 3 painéis, que baixa um arquivo
`.xlsx` com 3 abas (uma por marketplace), cada uma com os campos que
realmente importam pra decisão: SKU, nome, custo, preço de venda, quanto
recebe e margem.

## Escopo confirmado com o usuário

- Formato: **`.xlsx` com 3 abas de verdade** (não 3 arquivos CSV separados)
  - decisão explícita: aceitar a dependência nova (`exceljs`) que isso exige.
- Colunas em cada aba: **SKU, Nome, Custo, Preço de venda, Recebe, Margem**
  - nenhum campo além desses.
- Botão: **duplicado nos 3 painéis** (ML/Shopee/TikTok), todos baixando o
  **mesmo arquivo** com as 3 abas - sem criar um componente/local
  compartilhado novo na página.
- **Substitui** o botão/rota antiga ("Baixar planilha com Preço ML", CSV só
  de ML) - não fica um botão novo ao lado do antigo.
- Marketplace sem precificação gerada ainda pro projeto: aba **existe, vazia,
  só com cabeçalho** - nunca omitida nem gera erro.

## Estado atual (achado na investigação)

- `app/api/projects/[id]/price-sheet/route.ts` (rota a ser substituída): gera
  CSV lendo campos **desatualizados** - `ProductReview.mlSuggestedPrice`,
  `mlCompetitorAverage`, `mlShippingCost`, `mlFeePercent` - que não são a
  fonte de dados que a tela de precificação usa hoje. A tela real
  (`app/precificacao/page.tsx`) lê de `PricingRun` → `PricingProductResult`
  (→ `PricingListingScenario` pro ML), escopado por `projectId` +
  `marketplace`, pegando sempre a rodada mais recente do projeto (não do
  usuário que gerou) - é essa fonte que a planilha nova precisa usar, não a
  antiga.
- **ML** grava o resultado final (`netReceivable`, `netMarginPercent`) na
  tabela `PricingListingScenario`, então dá pra ler direto. `lib/pricing-decision-view.ts`
  (`toPricingDecision()`) já monta a decisão exibida na tela a partir desses
  dados - a rota nova reaproveita essa mesma função, não recalcula por conta
  própria.
- **Shopee e TikTok** não persistem o resultado calculado (recebível,
  margem) - os painéis (`components/ShopeePricingTable.tsx`,
  `components/TikTokPricingTable.tsx`) calculam **no cliente**, a cada
  render, chamando `evaluateShopeePrice()`/`evaluateTikTokPrice()`
  (`lib/shopee-pricing.ts`, `lib/tiktok-pricing.ts`) a partir dos campos
  brutos salvos em `PricingProductResult` (custo, preço, comissão, frete,
  imposto, taxas extras - tudo em `Float` reais na tabela, as funções
  esperam `*Cents` inteiro). A rota nova precisa fazer essa mesma conversão
  reais→centavos e chamar as mesmas funções **no servidor**, pra o número no
  Excel bater exatamente com o que a tela mostra - nunca duplicar a lógica de
  taxa/comissão num segundo lugar.
- Não existe nenhuma biblioteca de geração de Excel no projeto
  (`package.json` sem `xlsx`/`exceljs`/`sheetjs`) - as menções a "xlsx" no
  repo hoje são só nomes de arquivo de teste do módulo de importação de
  planilha de produtos (`SpreadsheetGrid.tsx`), sem relação com geração de
  arquivo.

## Abordagem técnica

### 1. Dependência nova

`npm install exceljs` - biblioteca MIT, sem dependências pesadas, gera
`.xlsx` com múltiplas planilhas (`workbook.addWorksheet(nome)`) e escreve
direto num buffer (`workbook.xlsx.writeBuffer()`), que vira o corpo da
resposta HTTP.

### 2. Rota nova: `GET /api/projects/[id]/pricing-sheet`

Substitui `app/api/projects/[id]/price-sheet/route.ts` (arquivo removido).
Mesmo padrão de auth das rotas de projeto existentes
(`getSessionUser()` + `ensureProjectAccess()`, 401/404 se não autenticado/
sem acesso).

Pra cada um dos 3 marketplaces (`"mercado_livre"`, `"shopee"`, `"tiktok"`),
nessa ordem:

1. Busca a `PricingRun` mais recente do projeto pro marketplace (mesma
   query - escopo `projectId` + `marketplace`, sem filtro de usuário - que
   `app/precificacao/page.tsx` já usa pra montar `decidedResults`).
2. Se não existir nenhuma rodada: cria a aba vazia (só cabeçalho) e passa
   pro próximo marketplace.
3. Se existir: busca os `PricingProductResult` dessa rodada.
   - **ML**: busca também o(s) `PricingListingScenario` de cada resultado e
     monta a decisão com `toPricingDecision()` (`lib/pricing-decision-view.ts`)
     - mesma função que a tela usa. Recebe = `netReceivable`; Margem =
     `netMarginPercent`.
   - **Shopee/TikTok**: converte os campos `Float` (reais) de
     `PricingProductResult` pros `*Cents` (inteiro, centavos) que
     `evaluateShopeePrice()`/`evaluateTikTokPrice()` esperam, chama a
     função, converte o resultado de volta pra reais. Recebe =
     `netReceivableCents / 100`; Margem = `marginBps / 100` (%).
4. Monta a aba: cabeçalho `SKU | Nome | Custo | Preço de venda | Recebe | Margem`,
   uma linha por `PricingProductResult`, valores monetários formatados como
   número (não texto), célula de margem como percentual.

Nome do arquivo: `precificacao-<nome-do-projeto>-<data>.xlsx`.

### 3. UI - botão nos 3 painéis

`components/MlPricingPanel.tsx`, `components/ShopeePricingPanel.tsx`,
`components/TikTokPricingPanel.tsx`: troca o link/botão existente (só no
painel de ML hoje, "Baixar planilha com Preço ML" →
`/api/projects/${projectId}/price-sheet`) por um botão igual nos 3,
apontando pra `/api/projects/${projectId}/pricing-sheet`, rótulo "Baixar
planilha" (sem mencionar um marketplace específico, já que baixa os 3).

## Testes

- `lib/pricing-decision-view.ts`: sem mudança, reaproveitado como está.
- Função pura nova (a decidir onde mora - provavelmente
  `lib/pricing-sheet.ts`) que monta uma linha de planilha a partir de um
  `PricingProductResult` + decisão/scenario calculado: testa que os 6 campos
  saem certos pros 3 formatos de entrada (ML via `PricingDecision`, Shopee/
  TikTok via `evaluate*Price()`).
- Teste de que marketplace sem `PricingRun` gera aba vazia (só cabeçalho),
  não erro.
- Sem teste de componente `.tsx` dedicado pro botão (sem infraestrutura de
  teste de componente React no repo) - verificação manual no navegador,
  baixando o arquivo e abrindo no Excel/Sheets pra conferir as 3 abas.

## Fora do escopo desta leva

- Qualquer campo além de SKU/Nome/Custo/Preço de venda/Recebe/Margem.
- Persistir o resultado calculado de Shopee/TikTok no banco (continuam
  calculados na hora, tanto na tela quanto na exportação).
- Formatação visual do Excel (cores, larguras de coluna, congelar cabeçalho)
  além do mínimo pra ser legível.
