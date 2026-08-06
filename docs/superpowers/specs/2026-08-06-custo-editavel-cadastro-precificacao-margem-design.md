# Custo editável no cadastro e na precificação por margem

## Objetivo

Hoje o custo do produto só chega via importação do Bling (`ProductReview.cost`/
`rawSpreadsheetData.Custo`). Se o Bling não estiver configurado, ou o valor
importado estiver errado, não existe jeito de corrigir na mão — exceto no modo
"valor desejado" da precificação (`ManualPriceGrid.tsx`), que já tem uma coluna
Custo editável. O pedido: levar essa mesma capacidade pra dois lugares que
ainda não têm — (1) a tela de revisão individual do produto na curadoria
("cadastro"), e (2) a grade de pré-visualização antes de gerar preço por
**margem** (hoje o usuário clica "Gerar" sem ver nem editar nada antes).

## Escopo confirmado com o usuário

- Grade de pré-visualização do modo margem: **reaproveita o `ManualPriceGrid`
  já existente**, escondendo a coluna "Valor desejado" (que só faz sentido no
  modo manual) — não é uma tela nova.
- Custo continua **sempre editável** na grade, mesmo quando já tem valor vindo
  do Bling (cobre tanto preencher o que falta quanto corrigir um valor
  errado) — mesma regra que já vale hoje pro modo manual, sem mudar.
- Vale pros **3 marketplaces** (ML, TikTok Shop, Shopee) nesta mesma leva — os
  3 painéis têm a mesma estrutura hoje.
- Na tela de cadastro, editar o campo Custo **invalida** aprovações de preço já
  aprovadas do produto (mesma regra que `/api/products/[id]/cost` já aplica
  hoje) — evita deixar uma aprovação com margem calculada a partir de um custo
  que não é mais o atual.

## Abordagem técnica

### 1. Grade de pré-visualização no modo margem (ML/TikTok/Shopee)

`app/precificacao/page.tsx` já busca `manualPricingProducts`
incondicionalmente pra página inteira (comentário explícito no código: é
assim justamente porque `ManualPriceGrid` é compartilhada entre as abas) — não
precisa de nova consulta ao banco.

`components/ManualPriceGrid.tsx` ganha um prop novo,
`showDesiredPrice?: boolean` (default `true`, preserva o comportamento atual
do modo manual sem quebrar nada). Quando `false`, a coluna "Preço manual"/
"Valor desejado" e sua célula de input somem — só a coluna "Produto / SKU" e
"Custo" (edição + salvamento automático ao sair do campo, já implementado,
sem mudança) continuam. A tabela vira efetivamente uma grade "produto + custo
editável".

`components/MlPricingPanel.tsx`, `TikTokPricingPanel.tsx` e
`ShopeePricingPanel.tsx`: o `{mode === "manual" && <ManualPriceGrid .../>}`
vira `{(mode === "manual" || mode === "margin") && <ManualPriceGrid
showDesiredPrice={mode === "manual"} .../>}` — a grade aparece nos dois
modos, só a coluna de valor desejado que é condicional. O botão "Gerar
precificação" continua onde está, sem mudança de posição ou de payload.

### 2. Campo Custo na tela de revisão individual ("cadastro")

`components/ProductSheetDataPanel.tsx` (painel "Produto da planilha", já
mostra SKU/GTIN/Marca/**Preço**/Estoque/NCM/pesos/medidas/Grupo, com o padrão
"Editar → formulário com todos os campos → Salvar/Cancelar", um único POST
pra `/api/products/[id]/sheet-data`) ganha um campo **"Custo (R$)"** logo ao
lado de "Preço (R$)" — mesmo componente `<Input className="tabular-nums">`,
mesmo placeholder style (`"99,90"`), tanto no modo leitura (lista `<dl>`)
quanto no formulário de edição. `product.cost` não aparece em lugar nenhum
dessa tela hoje — este é o primeiro lugar que expõe esse campo lá.

`app/api/products/[id]/sheet-data/route.ts` ganha um branch novo, espelhando
exatamente o que já existe pra `price` (linha 45 hoje: `if (has("price")) {
data.price = parseBrazilianNumber(body.price); sheet["Preço"] = str(body.price);
}`):

```ts
if (has("cost")) {
  data.cost = parseBrazilianNumber(body.cost);
  sheet.Custo = str(body.cost);
}
```

(a chave bruta precisa ser exatamente `Custo`, não `custo`/outra variação, pra
bater com o que `readProductCost()` — `lib/product-cost.ts` — já procura
primeiro.)

Como o custo mudando precisa invalidar aprovações aprovadas (decisão
confirmada), a rota ganha a mesma lógica que `/api/products/[id]/cost/route.ts`
já tem — calcula `costChanged` (comparando `product.cost` atual com o valor
recebido, só quando `has("cost")`) antes do update, e envolve o
`productReview.update` final + a invalidação condicional de
`MarketplacePriceApproval` num `prisma.$transaction`, igual ao endpoint
irmão. Esse é o único campo desta rota que precisa desse cuidado extra — os
demais (`price`, `stock`, etc.) continuam sem invalidação, comportamento
inalterado.

## Testes

- `components/ManualPriceGrid.tsx`: sem teste de componente dedicado (mesma
  decisão já tomada nesta sessão — sem infraestrutura de teste `.tsx` no
  repo) — cobertura via `tsc --noEmit` e checagem manual/leitura de que
  `showDesiredPrice={false}` esconde a coluna certa sem afetar a de custo.
- `app/api/products/[id]/sheet-data/route.ts`: testes novos pro branch de
  `cost` — grava `ProductReview.cost` + `rawSpreadsheetData.Custo`; invalida
  aprovações aprovadas quando o custo muda; **não** invalida quando salva o
  mesmo valor (evita ruído em salvar sem mudar nada, mesmo padrão já usado em
  `/api/products/[id]/cost`); campos que não são `cost` continuam sem
  invalidação (regressão).

## Fora do escopo desta sessão

- Migration nova — `ProductReview.cost` já é `Float?`, sem mudança de schema.
- Mudar o padrão de salvamento da tela de cadastro (continua "Editar →
  Salvar/Cancelar" pra todos os campos, custo incluso — não vira
  salvamento-ao-sair-do-campo só pra esse campo).
- Qualquer mudança na página de precificação além de mostrar a grade também
  no modo margem (o motor de cálculo, os payloads de geração, tudo o mais
  permanece igual).
