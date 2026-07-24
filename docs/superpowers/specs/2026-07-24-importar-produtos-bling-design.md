# Importar produtos do Bling (fluxo inverso) — Design

- **Data:** 2026-07-24
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** puxar os produtos do catálogo de uma conta Bling já vinculada a um projeto, criando/atualizando `ProductReview`, incluindo o custo — para continuar cadastros e alimentar a aba de precificação já existente do projeto.

## 1. Contexto e problema

Hoje a integração com o Bling é só de **saída**: `app/api/export/bling-api/route.ts` envia produtos do AutomaTruth para o Bling (1 produto por requisição, via `upsertBlingProduct` em `lib/bling-products.ts`). Não existe nenhum fluxo de **entrada** — puxar o que já está cadastrado no Bling de volta para o AutomaTruth.

Isso limita dois casos de uso:
1. Continuar o cadastro de produtos que já existem no Bling do cliente, sem recriá-los manualmente.
2. Precificar produtos de qualquer cliente: a aba de precificação (`app/precificacao`, `lib/pricing-engine.ts`) já sabe ler o custo do produto — só falta o custo chegar até ela. Hoje o custo só existe se alguém importou uma planilha com uma coluna de custo; produtos que só existem no Bling não têm custo nenhum no AutomaTruth.

**Objetivo:** um botão "Importar do Bling" no painel do projeto que puxa os produtos da conta Bling vinculada (via `ProjectBlingApp`, já existente) e os grava como `ProductReview` do projeto, com custo estruturado.

## 2. Decisões (do brainstorming)

- **Escopo: produtos do catálogo, não vínculos de anúncio de marketplace.** O Bling gerencia produto e anúncio separadamente; o custo mora no produto, que é o que destrava tanto o cadastro quanto a precificação. Vínculo anúncio↔canal fica fora de escopo.
- **Disparo manual, por botão** ("Importar do Bling"), não cron nem webhook. Mesma filosofia do botão de export existente: previsível, e reexecutável para atualizar.
- **Upsert por SKU:** produto novo é criado; produto já existente no projeto (mesmo SKU) é atualizado com os dados vindos do Bling. Não há área de revisão intermediária — o upsert é direto no `ProductReview` do projeto.
- **Custo:** o `ProductReview` ganha uma coluna `cost` dedicada (hoje não existe — a precificação só lê custo de dentro do JSON `rawSpreadsheetData`). A importação grava o custo **nos dois lugares** (coluna `cost` + chave `Custo` dentro de `rawSpreadsheetData`) para (a) a engine de precificação funcionar imediatamente sem mudança nela e (b) o campo ficar estruturado/consultável para uso futuro (ex.: visão cross-cliente, fora de escopo aqui).
- **Escopo de precificação nesta entrega: só disponibilizar o custo.** Nenhuma UI nova de preço, nenhum botão de "precificar em lote pós-importação". A aba de precificação do projeto, que já existe, passa a funcionar com esses produtos.
- **Curadoria de IA não é sobrescrita:** re-importar um SKU já existente atualiza os campos "de fonte Bling" (nome, custo, preço, estoque, GTIN, NCM, marca) mas não mexe em título/descrição gerados por IA, imagens, ou outros campos de curadoria do AutomaTruth.

## 3. Arquitetura

Espelha a estrutura do export existente (`lib/bling-products.ts` + `app/api/export/bling-api/route.ts`), reaproveitando toda a infra de autenticação/paginação/retry já pronta em `lib/bling-client.ts` (`blingFetch`).

### 3.1 Leitura — `lib/bling-import.ts` (novo)

```
listBlingProducts(projectId, page) → GET /produtos (paginado) via blingFetch
getBlingProductDetail(blingId, projectId) → GET /produtos/{id}
  (o Bling só retorna precoCusto e variações no detalhe, não na listagem)
mapBlingProductToReview(blingProduct) → shape parcial de ProductReview
```

Mapeamento de campos: `codigo`→`sku`/`rowId`, `nome`→`originalName` (e `normalizedName` se vazio), `preco`→`price`, `precoCusto`→`cost`, `estoque`→`stock`, `gtin`→`gtin`, `ncm`→`ncm`, `marca`→`brand`. Produto com variações: 1 `ProductReview` pai + 1 por variação, usando o padrão já existente `relationType="variation"` / `parentSku`.

### 3.2 Rota — `app/api/import/bling/route.ts` (novo)

Segue o mesmo padrão de auth do export (`getSessionUser` + `getCurrentProject`/`resolveAccessibleProject` + `normalizeErp(project.erp) === "bling"`):

- **`GET`** — status da conexão (via `getBlingConnectionStatus`) + contagem de produtos disponíveis no Bling (para o botão mostrar "X produtos para importar").
- **`POST`** — executa a importação: pagina `listBlingProducts`, para cada item busca o detalhe (custo/variações), mapeia e faz upsert por `(projectId, sku)`. Retorna resumo: `{ created, updated, skipped, errors: [...] }`. Loga em `WebhookLog`, como as demais chamadas Bling.

### 3.3 Upsert no banco

**Atenção:** `rowId` não é o SKU — vem da planilha de origem (`lib/import-row.ts`, `lib/ml-import.ts`) e é o campo da constraint única (`@@unique([projectId, rowId])`), não `sku`. Um produto que já existe no projeto (importado via planilha e/ou exportado pro Bling antes) tem um `rowId` que nada tem a ver com o código Bling — então o match de upsert não pode ser feito por `rowId`. A busca do produto existente segue esta ordem, por projeto:

1. **Por `blingProductId`** — se o produto já foi exportado pro Bling antes (fluxo atual grava `blingProductId` no `ProductReview`), este é o match mais confiável.
2. **Por `sku`** (`findFirst` em `projectId + sku`) — cobre produtos importados via planilha que nunca foram exportados, mas têm o mesmo SKU do Bling.
3. **Nenhum dos dois casa** → produto novo.

Resultado:
- **Produto novo** → cria `ProductReview`, com `rowId` gerado deterministicamente a partir do código Bling (ex.: `` `bling-${codigo}` ``, para a importação ser idempotente se rodada de novo), `status = "pending_review"` (mesmo default atual), `blingProductId` preenchido.
- **Produto já existente** (por `blingProductId` ou `sku`) → `update` restrito aos campos de fonte Bling (`originalName`, `price`, `cost`, `stock`, `gtin`, `ncm`, `brand`, `rawSpreadsheetData.Custo`, `blingProductId`); `rowId` existente não é tocado. Campos de curadoria (título/descrição de IA, imagens, `status`, flags de aprovação) ficam intocados.

### 3.4 Schema (Prisma)

Adiciona campo em `ProductReview`:

```prisma
cost Float?
```

Migration puramente aditiva (nullable, sem default) — não quebra nenhuma linha existente.

### 3.5 UI

Botão **"Importar do Bling"** em `components/BlingProjectPanel.tsx` (mesma tela do export, `app/bling/page.tsx`), ao lado do fluxo de export. Ao clicar: `POST /api/import/bling`, mostra progresso e o resumo final (criados/atualizados/erros), no mesmo estilo do `BlingApiExportButton.tsx`.

## 4. Erros e bordas

- Conta não conectada / token expirado → mensagem reaproveitando `getBlingConnectionStatus` (mesma UX do export).
- Produto sem `precoCusto` no Bling → importa normalmente, `cost` fica `null`; a precificação já sabe lidar com custo ausente.
- Rate limit (429) / erro 5xx → já tratado pelo retry/backoff do `blingFetch`.
- Falha parcial no meio da paginação → resumo reporta o que falhou; reexecutar é seguro (upsert é idempotente).

## 5. Fora de escopo (não-objetivos)

- Puxar vínculos de anúncio de marketplace (ML/Shopee) geridos pelo Bling.
- Sincronização automática (cron) ou webhook em tempo real.
- Área de revisão/staging antes do produto entrar como `ProductReview` oficial.
- Qualquer UI nova de precificação ou botão de "precificar em lote pós-importação".
- Visão cross-cliente de precificação (juntar produtos de vários projetos numa tela só).

## 6. Testes (Vitest, seguindo os `bling-*.test.ts` existentes)

1. `mapBlingProductToReview`: mapeamento correto incluindo variações e caso de custo ausente (`precoCusto` nulo/ausente → `cost = null`).
2. Upsert: cria `ProductReview` novo corretamente; casa produto existente **por `blingProductId`** e, na ausência dele, **por `sku`** (não por `rowId`); atualiza sem sobrescrever campos de curadoria de IA (título/descrição/imagens/status) nem o `rowId` original.
3. `listBlingProducts`: paginação (múltiplas páginas concatenadas corretamente).
4. Rota `POST /api/import/bling`: resumo `{created, updated, skipped, errors}` correto em cenário misto (alguns novos, alguns existentes, um erro simulado).

## 7. Migração / rollout

- Deploy sem quebra: migration aditiva (`cost Float?` nullable). Nenhum dado existente é alterado.
- Feature nova e opt-in: só aparece para projetos com `erp = "bling"` e conexão ativa; não afeta Olist nem projetos sem Bling.
