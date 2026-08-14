# Precificação: lista única de cards (aguardando + decidido)

## Objetivo

Hoje a tela `/precificacao` (Mercado Livre, Shopee, TikTok Shop) mostra a
área de produtos em **duas visualizações separadas**: uma tabela de
"Produto/SKU + Custo" no topo (`ManualPriceGrid`, todos os produtos
elegíveis do projeto, sem foto) e, embaixo, a lista "Decisões de preço"
(`PricingWorkspace` no ML; `ShopeePricingTable`/`TikTokPricingTable` nos
outros dois) só com produtos que já saíram de uma rodada de geração, com
foto, preço, lucro, margem e checkbox de seleção (hoje usado só para
seleção em massa rumo ao envio ao Bling). O usuário acha essa divisão
confusa e quer **uma única lista de cards de produto**, com foto e custo
sempre visíveis, checkbox de seleção sempre presente, e onde o card muda de
formato (de "aguardando" para "decidido") assim que aquele produto é
precificado.

Hoje também não existe geração seletiva: "Gerar precificação" sempre
processa **todos** os produtos elegíveis do projeto de uma vez (roda em
background, 3-6 min, `PricingRun` novo do zero). O usuário quer escolher
manualmente quais produtos entram em cada rodada, incluindo regerar um
produto isolado sem afetar os demais.

## Escopo confirmado com o usuário

- Aplicado aos **3 marketplaces** (Mercado Livre, Shopee, TikTok Shop),
  cada um mantendo os recursos que já tem hoje — o ML continua com
  confirmação de categoria, seleção de concorrentes e cupom; Shopee/TikTok
  continuam mais simples. Só o **formato** da área de produtos vira card
  unificado, não iguala funcionalidade entre marketplaces.
- O painel **"Regras desta rodada"** (margem, imposto, encargo,
  reputação, tipo de envio, botão "Simular produto") continua exatamente
  como está, fixo no topo. Só a área de produtos abaixo dele muda.
- **Estados do card**:
  - *Aguardando*: produto sem nenhuma decisão de preço ainda. Mostra foto,
    nome, SKU, campo de custo editável (mesmo comportamento de hoje —
    salva no blur), checkbox.
  - *Decidido*: produto com uma decisão de preço já calculada. Mesmas
    colunas de hoje (anúncio/frete, custo, preço recomendado, taxas, você
    recebe, lucro, margem, situação, ação "Aprovar preço"), em formato de
    card, com o mesmo checkbox.
- **Checkbox muda de sentido conforme o estado** — não existem dois
  controles de seleção diferentes:
  - Aguardando ou decidido-e-**ainda não aprovado** → checkbox seleciona
    para (re)gerar precificação.
  - Decidido-e-**aprovado** → o mesmo checkbox passa a selecionar para
    envio em lote ao Bling (comportamento já existente do
    `BlingPricePublisher`, sem mudança).
- **Geração exige seleção manual**: todos os cards "aguardando" começam
  **desmarcados**. "Gerar precificação" só processa o que estiver marcado;
  sem seleção, o botão fica desabilitado. Um botão "selecionar todos"
  cobre o caso de quem quer gerar em lote como hoje.
- **Regerar um produto já decidido**: marcar o checkbox dele (junto ou
  separado de outros aguardando) e clicar "Gerar precificação" de novo.
  Recalcula na hora com as regras atuais do painel + custo salvo no card —
  sem abrir nenhum painel de ajuste extra. O resultado novo passa a ser a
  decisão vigente daquele produto.
- Nova aba de filtro **Aguardando**, ao lado de Todos/Pendentes/Alertas/
  Aprovados. As quatro abas existentes mantêm o sentido de hoje (só
  produtos já processados); "Todos" passa a incluir também os aguardando.

## Fora do escopo

- Igualar recursos entre marketplaces (categoria/concorrentes/cupom só no
  ML continuam só no ML).
- Mudar o painel "Regras desta rodada" ou o modal "Simular produto"
  (simulador avulso, sem produto real).
- Painel de ajuste fino por produto antes de regerar (a regeração usa
  sempre as regras atuais do painel — se o usuário quiser outro custo,
  edita o custo no card antes de marcar e gerar).
- Mudar a lógica de aprovação (`MarketplacePriceApproval`) ou o fluxo de
  envio ao Bling (`BlingPricePublisher`) além de reaproveitar a seleção
  existente.

## Abordagem técnica

### 1. Resolver "última decisão por produto" (não mais "resultado da última rodada")

Hoje `app/precificacao/page.tsx` busca `latestRun` (o `PricingRun` mais
recente do projeto+marketplace) e usa `latestRun.results` como a lista de
"decididos". Isso quebra assim que uma rodada passa a ser **parcial**
(gerar/regerar só os produtos selecionados): o resultado de um produto que
não entrou na rodada mais recente sumiria da tela.

Troca a query por "resultado mais recente por produto", usando
`distinct` do Prisma (já suportado, sem SQL raw):

```ts
const latestResults = await prisma.pricingProductResult.findMany({
  where: {
    productReviewId: { in: eligibleProductIds },
    pricingRun: { projectId: id, marketplace }
  },
  orderBy: { createdAt: "desc" },
  distinct: ["productReviewId"],
  include: { scenarios: true, competitors: true, marketplacePriceApprovals: true }
});
```

Mescla com `eligibleProducts` (a mesma lista de `ProductReview` que
`ManualPriceGrid` já busca hoje, adicionando `ownImages` ao `select` — já
usado por `PricingWorkspace.tsx:631` como fonte de foto, só faltava entrar
nessa query): para cada produto, se existe entrada em `latestResults` por
`productReviewId` → card decidido; senão → card aguardando. Vira uma lista
única `PricingCardItem[]` (union `{ state: "aguardando", product } |
{ state: "decidido", product, result }`) passada pro componente novo.

### 2. Componente novo: `components/pricing/PricingProductCards.tsx`

Substitui `ManualPriceGrid` + `PricingWorkspace`/`ShopeePricingTable`/
`TikTokPricingTable` como a área de produtos dentro de cada painel
(`MlPricingPanel.tsx`, `ShopeePricingPanel.tsx`, `TikTokPricingPanel.tsx`).
Responsabilidades genéricas (iguais nos 3 marketplaces):

- Grid de cards com foto, nome, SKU, custo editável, checkbox.
- Estado de seleção (`Set<string>` de `productReviewId`), com
  `useShiftClickRange` e `saveSelectionIds`/`loadSelectionIds`
  (`lib/selection-storage.ts`) já existentes — reaproveita o padrão de
  `PricingWorkspace` de hoje, só trocando a chave pra incluir os dois
  estados possíveis.
- Abas de filtro (Aguardando/Todos/Pendentes/Alertas/Aprovados) e busca por
  produto/SKU.
- Botão "selecionar todos" / "limpar seleção".
- Slot (`renderDecidedExtra?: (item) => ReactNode`) para o conteúdo
  específico de cada marketplace dentro do card decidido — no ML, plugado
  com o que hoje vive em `PricingWorkspace`/`PricingDecisionTable.tsx`
  (categoria, concorrentes, `ProductSimulator`, cupom); Shopee/TikTok
  passam `undefined` ou um slot mais simples, mantendo o que já têm.
- Campo **"Valor desejado (líquido)"** no card aguardando, condicionado ao
  mesmo toggle "Por margem" / "Por valor desejado" que já existe no painel
  de regras (`ManualPriceGrid.tsx:20,83-85`, prop `showDesiredPrice`) — sem
  mudança de comportamento, só migra do formato de tabela pro card. O
  painel (`MlPricingPanel.tsx` e equivalentes) continua dono do estado
  `manualPrices`/`mode` e monta o mesmo `body.manualPrices` ao chamar
  gerar; a diferença é que agora esse body também carrega
  `productReviewIds` (seção 3).

Card decidido continua chamando os mesmos endpoints de aprovação
(`POST /api/pricing/approvals`) e o mesmo `BlingPricePublisher` de hoje —
só a casca visual (tabela → card) muda.

`components/PricingDecisionTable.tsx` (hoje só um módulo de tipos/helpers,
não renderizado em lugar nenhum) fornece os tipos reaproveitados
(`PricingDecisionResult`, `MarketplaceApproval`, `MlApprovalCandidate`)
para o card decidido do ML.

### 3. Geração seletiva no backend

`app/api/projects/[id]/generate-ml-prices/route.ts` (e os equivalentes
Shopee/TikTok) passam a aceitar `productReviewIds?: string[]` no body.
Quando presente, filtra a query de `products`
(`route.ts:57-86` hoje busca todos os elegíveis) com
`id: { in: productReviewIds }` antes de criar o `PricingRun` e chamar
`processRun`. Sem o campo (ou lista vazia), a rota responde erro — não
existe mais "gerar tudo" implícito; o "selecionar todos" do front é quem
garante isso quando o usuário realmente quer processar tudo.

O restante do pipeline (`processRun`, criação do `PricingRun`,
polling via `/api/pricing/runs?id=`) não muda — uma rodada de 1 produto
segue o mesmo caminho de uma rodada de 200, só com `totalRows` menor (e
portanto bem mais rápida, já que o tempo hoje é dominado pelas chamadas
por produto).

### 4. Card "aguardando" — custo editável

Reaproveita o `PUT /api/products/[id]/cost` que `ManualPriceGrid` já usa
(`ManualPriceGrid.tsx:44-71,107-120`) — mesmo endpoint, mesmo
comportamento de salvar no blur, só migrando pro layout de card.

## Testes

- Query de "última decisão por produto": produto sem nenhum resultado →
  aguardando; produto com resultado numa rodada antiga e não incluído na
  rodada mais recente → continua aparecendo como decidido (não some);
  produto com resultados em duas rodadas → usa o mais recente
  (`distinct` + `orderBy desc`).
- Rota `generate-*-prices`: sem `productReviewIds` → erro; com lista
  vazia → erro; com lista parcial → só os produtos da lista entram no
  `PricingRun` novo (`totalRows` bate com o tamanho da lista); produto já
  decidido incluído de novo na lista → gera um resultado novo que passa a
  ser o mais recente (mesma query da última decisão já cobre isso).
- Componente `PricingProductCards`: sem teste de componente `.tsx`
  dedicado (mesma decisão de specs anteriores deste repo — sem
  infraestrutura de teste de componente React); checagem manual no
  navegador nos 3 marketplaces cobrindo os dois estados de card, seleção
  (individual, shift+clique, selecionar todos), filtro por aba, geração
  parcial e regeração de 1 produto já aprovado (confirmar que o checkbox
  troca de sentido corretamente antes/depois da aprovação).
