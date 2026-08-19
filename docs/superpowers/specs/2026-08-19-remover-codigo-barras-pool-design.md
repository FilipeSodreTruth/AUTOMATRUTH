# Remover código de barras do pool interno (devolver pra reuso)

## Objetivo

Hoje, quando um produto sem GTIN usa o botão "Atribuir código interno"
(`ProductSheetDataPanel.tsx`, chama `POST /api/products/[id]/barcode/assign`),
o código sai do pool interno (`BarcodePoolCode`) e fica preso a esse produto
**pra sempre** — mesmo comentário no código confirma a regra: "NUNCA volta
pro pool, mesmo que o GTIN do produto seja trocado depois". Isso é
intencional para código real de fornecedor (nunca devolver ao pool
compartilhado), mas é rígido demais para o código *interno* do próprio pool:
se o operador atribuiu por engano, ou o produto some da grade, o código fica
gasto sem necessidade.

Esta feature adiciona um botão "Remover código" na página do produto, que
desfaz a atribuição de um código vindo do pool e o devolve como disponível
para outro produto usar.

## Escopo confirmado com o usuário

- **Onde aparece**: só na página do produto (`ProductSheetDataPanel.tsx`),
  ao lado de onde hoje mostra o GTIN — não em massa na aba Produtos.
- **Quando aparece**: só quando o GTIN atual do produto **veio do pool
  interno** (existe um `BarcodePoolCode` com `assignedProductReviewId` igual
  ao produto e `status: "assigned"`). Um GTIN real, digitado à mão pelo
  operador via "Editar", **nunca** tem essa origem — o botão simplesmente
  não aparece nesse caso, e a única forma de limpar continua sendo a edição
  manual da planilha (que já existe e não muda).

## Modelo de dados

Nenhum campo novo. `BarcodePoolCode` já tem tudo que precisa
(`prisma/schema.prisma:446-462`): `status`, `assignedProductReviewId` e os
demais campos `assigned*`, todos soft-reference (sem FK), já usados pelo
caminho de atribuição.

## Lógica compartilhada (`lib/barcode-assignment.ts`)

Nova função `unassignBarcodeFromProduct`, irmã de `assignBarcodeToProduct`
(mesmo arquivo, mesmo padrão de transação):

```ts
export type BarcodeUnassignOutcome =
  | { kind: "unassigned" }
  | { kind: "not-pool-code" };

export async function unassignBarcodeFromProduct(
  product: { id: string; rawSpreadsheetData: string | null }
): Promise<BarcodeUnassignOutcome>
```

Dentro de uma `prisma.$transaction`:
1. `findFirst` em `BarcodePoolCode` por `assignedProductReviewId: product.id,
   status: "assigned"`. Não achou → `{ kind: "not-pool-code" }` (defesa: o
   GTIN não veio do pool, ou já foi liberado por outra requisição).
2. Achou → `update` desse registro: `status: "available"`, `assignedAt:
   null` e todos os `assigned*` voltam a `null` (mesmo shape que o rollback
   de corrida já usa em `assignBarcodeToProduct`, linhas 65-77).
3. `productReview.update`: `gtin: null` e espelha em
   `rawSpreadsheetData` (`{ ...sheet, GTIN: undefined }` removendo a chave,
   mesmo padrão de merge que a atribuição usa ao gravar).

Sem loop de tentativas (diferente da atribuição) — é uma operação sobre UM
registro já identificado, não uma disputa por "o próximo disponível".

## Rota

Nova `app/api/products/[id]/barcode/unassign/route.ts`, espelhando
`app/api/products/[id]/barcode/assign/route.ts` linha a linha:

- 401 sem sessão, 403 se `isCliente`.
- 404 se produto não existe.
- Checa acesso ao projeto via `ensureProjectAccess` (403 se negado).
- 400 se `!product.gtin` ("Produto não tem código pra remover.").
- Chama `unassignBarcodeFromProduct`. `kind: "not-pool-code"` → 400 ("Esse
  código não veio do nosso pool interno — não dá pra devolver.").
- Sucesso → `{ ok: true }`.

## UI (`components/ProductSheetDataPanel.tsx`)

- Novo prop `barcodeFromPool: boolean`, calculado no server component
  (`app/products/[id]/page.tsx`) com uma consulta extra:
  `prisma.barcodePoolCode.findFirst({ where: { assignedProductReviewId:
  product.id, status: "assigned" }, select: { id: true } })` → booleano.
- Bloco novo, visível quando `product.gtin && barcodeFromPool && !isCliente`
  (ao lado do bloco existente "Sem GTIN." / "Atribuir código interno", que
  já só aparece no caso oposto — os dois nunca aparecem juntos): botão
  secundário pequeno, ícone `X` ou `ScanBarcode` riscado, texto "Remover
  código". `onClick` confirma com `window.confirm` (mesmo padrão usado em
  `CategoriesPanel.tsx`) explicando que o código libera pra outro produto
  usar. Estado de loading (`Loader2`) e erro inline seguem o mesmo padrão
  de `assignBarcode`/`barcodeError` já existentes no arquivo.
- Sucesso: `router.refresh()` (recarrega o produto do servidor, GTIN some
  da tela e o bloco "Sem GTIN." reaparece).

## Fora de escopo

- Remoção em massa na aba Produtos.
- Qualquer aviso sobre o produto já ter sido exportado com aquele código
  antes — a mensagem de confirmação menciona isso em uma frase, sem lógica
  adicional de checagem.
