# Custo, peso e medidas na planilha editável e no CSV

## Objetivo

Hoje a tabela editável de Produtos (`components/ProductSheetEditor.tsx`) mostra
só Título, SKU, GTIN, Marca, NCM, Preço, Estoque e Status. Faltam campos que o
operador precisa ver/editar pra trabalhar direito: custo, peso líquido, peso
bruto, largura, altura e profundidade. O CSV exportado ("Exportar CSV") também
não traz custo. A ideia é fechar as duas pontas — tela e arquivo — sem duplicar
lógica que já existe.

## Escopo confirmado com o usuário

- Campos a adicionar: **custo, peso líquido, peso bruto, largura, altura e
  profundidade**. Nenhum campo além desses.
- Vale nos **dois lugares**: tabela editável dentro do app **e** CSV
  (exportar + "Atualizar pela planilha").
- Layout da tabela: rolagem horizontal (igual Google Sheets/Excel), sem
  agrupar peso/medidas numa coluna só nem esconder atrás de clique extra.
- Seção de precificação (o pedido original também citava "todos os campos
  devem salvar sozinho"): **fora de escopo** — confirmado que o campo "Seu
  custo" do simulador já salva ao sair do campo (sem botão), e não existe
  nenhum outro campo de preço/custo com botão de salvar explícito na
  precificação hoje.

## Estado atual (achado na investigação)

Peso e medidas **já existem** ponta a ponta no CSV — exportação e importação
— porque vivem dentro do JSON `ProductReview.rawSpreadsheetData` desde que a
importação por planilha foi construída (`lib/curation-engine.ts`,
`lib/sheet-csv.ts`). O único campo genuinamente ausente em tudo é **custo**:
não está na tabela, não está no CSV de exportação, e não é lido na
importação.

A rota que salva célula-a-célula (`app/api/products/[id]/sheet-data/route.ts`)
já sabe lidar com os 6 campos, incluindo custo — grava no campo real
`ProductReview.cost` **e** espelha em `rawSpreadsheetData.Custo` (pro fallback
legado de `lib/product-cost.ts:readProductCost()`), e invalida
`MarketplacePriceApproval` aprovadas quando o custo muda (foram calculadas com
o valor antigo). Essa lógica não precisa ser reescrita, só reaproveitada.

## Abordagem técnica

### 1. Tabela editável — só front-end

`components/ProductSheetEditor.tsx`: adiciona 6 entradas ao array `EDITABLE`
(mesmo padrão das colunas existentes — cada uma já sabe montar o payload pro
`POST /api/products/[id]/sheet-data` com o nome de campo certo:
`cost`/`pesoLiquido`/`pesoBruto`/`largura`/`altura`/`profundidade`, que a rota
já aceita). Nenhuma mudança de backend é necessária pra este item — a rota já
suporta todos os 6 campos, só não são expostos na UI hoje.

Layout: mantém a rolagem horizontal já usada na tabela (não introduz
agrupamento nem colapso) — 8 colunas viram 14.

### 2. Exportar CSV — adiciona só "Custo"

- `lib/spreadsheet.ts`: adiciona `"Custo"` a `REQUIRED_SPREADSHEET_COLUMNS`
  (peso/medidas já estão lá, não mexe).
- `lib/sheet-csv.ts`: `ExportProductRow` ganha `cost: number | null`;
  `productToCsvRow()` ganha a linha `Custo: p.cost != null ? String(p.cost).replace(".", ",") : firstNonEmpty(s.Custo, s.custo, s["Custo (R$)"])`
  — mesmo padrão de fallback que `Preço`/`Estoque` já usam (campo real
  primeiro, JSON antigo como reserva).
- `app/api/products/sheet-export/route.ts`: adiciona `cost: true` ao
  `select` do Prisma.

### 3. "Atualizar pela planilha" (importação) — grava custo nos dois caminhos

- `lib/curation-engine.ts`, `normalizeSpreadsheetRow()`: adiciona
  `Custo: row.Custo ?? row["Custo"] ?? ""` (mesmo padrão de leitura das
  outras colunas).
- **Produto novo** (`lib/ml-import.ts`, `productDataFromPayload()`): adiciona
  `cost: parseBrazilianNumber(sheet.Custo ?? sheet.custo)` ao objeto
  retornado — hoje esse campo não é setado nem quando a planilha original de
  importação já tinha uma coluna de custo (fallback legado só era lido depois,
  na hora de gerar preço).
- **Produto existente, casado por SKU**
  (`app/api/products/sheet-sync/route.ts`): no bloco de update, adiciona
  `data.cost = parseBrazilianNumber(norm.Custo)` e espelha
  `sheet.Custo = norm.Custo`. Reaproveita a mesma invalidação de
  `MarketplacePriceApproval` que `sheet-data/route.ts` já faz quando o custo
  muda (comparar `match` antigo vs. novo antes do update, dentro de uma
  transação) — sem isso, uma reimportação em massa que muda custo deixaria
  aprovações de preço desatualizadas silenciosamente, a mesma falha que a
  edição célula-a-célula já resolveu.

### 4. Seção de precificação

Sem mudança — confirmado que já funciona no padrão pedido.

## Compatibilidade

"Custo" vira coluna **obrigatória** (cabeçalho precisa existir; célula pode
vir vazia), no mesmo padrão de peso/medidas hoje. **Correção pós-revisão
final**: célula "Custo" vazia (CSV exportado antes desta mudança, ou
qualquer planilha de fornecedor sem coluna de custo) nunca é rejeitada nem
apaga o custo existente — `emptyCanonicalRow()` já inicializa toda coluna
obrigatória com `""`, então célula em branco só significa "não mexer no
custo já gravado" (ver `app/api/products/sheet-sync/route.ts` e
`lib/import-row.ts`).

## Testes

- `lib/sheet-csv.ts`: `productToCsvRow()` inclui `Custo` lendo o campo real
  com fallback pro JSON antigo (teste espelha o padrão já existente pra
  `Preço`/`Estoque`).
- `lib/curation-engine.ts`: `normalizeSpreadsheetRow()` lê `Custo` da
  planilha.
- `lib/ml-import.ts`: `productDataFromPayload()` grava `cost` no produto novo
  a partir do `Custo` normalizado.
- `app/api/products/sheet-sync/route.ts`: update por SKU grava `cost` e
  invalida `MarketplacePriceApproval` aprovadas quando o custo muda (mesmo
  padrão de teste que provavelmente já existe pra `sheet-data/route.ts`).
- Sem teste de componente `.tsx` dedicado pra `ProductSheetEditor.tsx` (sem
  infraestrutura de teste de componente React no repo) — verificação manual
  no navegador.

## Fora do escopo desta leva

- Qualquer campo além de custo/peso líquido/peso bruto/largura/altura/
  profundidade.
- Mudança na seção de precificação (já está como deveria).
- Agrupamento/colapso de colunas na tabela.
