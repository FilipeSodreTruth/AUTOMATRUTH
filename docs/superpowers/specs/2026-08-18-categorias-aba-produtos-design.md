# Categoria na aba de Produtos (coluna, filtro, reatribuição em massa)

## Objetivo

A feature de categorias (spec `2026-08-18-categorias-fotos-referencia-design.md`, ainda no
PR #4, não mergeada) deixou a categoria visível só em dois lugares: a tela `/categorias`
(gestão da categoria em si) e o seletor dentro da aba Imagens de cada produto individual.
Testando manualmente antes do merge, faltou um jeito de ver e ajustar categoria **na aba de
Produtos** (`/products`), sem precisar abrir produto por produto — especialmente importante
logo depois de importar, antes de gerar imagem nenhuma, pra corrigir classificação errada da
IA em lote.

Também apareceu um bug real durante o teste: a IA criou duas categorias quase-idênticas
("Cores e Acabamentos" e "Cores eAcabamentos") em vez de reaproveitar uma só.

## Escopo confirmado com o usuário

- Reatribuir categoria na aba de Produtos é **só em massa, pela seleção** (o checkbox que já
  existe pra exportar/excluir/atribuir GTIN) — sem seletor linha a linha na tabela.
- O botão de mudar categoria em massa permite **escolher uma categoria existente OU criar uma
  nova ali mesmo** (digitando o nome), sem precisar ir em `/categorias` primeiro.
- Inclui nesta leva o fix de categoria quase-duplicada: normaliza espaço/maiúscula-minúscula
  antes de decidir se reaproveita uma categoria existente, no código (não só no prompt da IA —
  prompt é instrução, não garantia, padrão já documentado neste repo).
- Mesclar categorias já criadas continua fora do escopo (como já estava na spec original) — a
  reatribuição em massa mais apagar a categoria vazia em `/categorias` já resolve o caso de uso
  de arrumar uma duplicata que já existe.

## Estado atual (achado na investigação)

- `components/products/ProductsWorklist.tsx`: tabela com colunas Produto/Status/Ação, barra de
  filtro com `Select` de Status + (admin) Imagens + ordenação, seleção via `useProductSelection`
  já usada por Exportar/Excluir/Atribuir GTIN em massa (`assign-bulk`, rota dedicada no
  servidor — não é loop de fetch no cliente).
- `lib/product-queue.ts`: `productInclude` (usado por `getProductQueue`, que alimenta o tipo
  `QueueProduct` e a prop `products` de `ProductsWorklist`) **não inclui a relação
  `category`** hoje — só `decisions`/`candidates`/`aiGenerations`/`images`. `categoryId`
  (escalar) já vem de graça, mas o nome da categoria (via relação) não.
- `app/products/page.tsx` não busca a lista de categorias do projeto hoje.
- `lib/product-category-import.ts` (`classifyProductCategories`): decide reaproveitar
  categoria existente comparando o `categoryName` que a IA devolveu contra
  `existingCategories` só por **igualdade exata de string** (via
  `prisma.productCategory.upsert({ where: { projectId_name: ... } })`). A IA às vezes não
  copia o nome existente ao pé da letra — resultado: categoria nova por diferença de espaço
  ou capitalização, mesmo a IA tendo visto a categoria existente no prompt.
- `app/api/products/[id]/category/route.ts` (`PATCH`, já existe): troca a categoria de UM
  produto e já chama `syncCategoryReferenceSlots` (helper compartilhado, criado na revisão
  final da feature) pra manter os slots 5/6 consistentes.
- `app/api/products/barcode/assign-bulk/route.ts`: exemplo já existente de rota bulk no
  servidor (não loop de fetch no cliente) pra usar como modelo de convenção.

## Abordagem técnica

### 1. Dados: `category` chega em `ProductsWorklist` sem query nova

Em `lib/product-queue.ts`, `productInclude` ganha:

```ts
category: { select: { id: true, name: true } }
```

Isso já propaga `product.category` pro tipo `QueueProduct` (derivado via
`Awaited<ReturnType<typeof getProductQueue>>`) sem tocar em mais nada.

Em `app/products/page.tsx`, busca a lista de categorias do projeto (mesmo formato que
`/categorias/page.tsx` já usa) e passa como prop nova `categories` pra `ProductsWorklist`.

### 2. UI — coluna, filtro, botão de reatribuir em massa

Em `components/products/ProductsWorklist.tsx`:

- **Coluna nova "Categoria"**, entre Status e Ação: `Chip` com `product.category?.name`, ou
  "Sem categoria" (tom `muted`) quando `categoryId` é nulo.
- **Filtro novo** na barra superior, mesmo padrão dos `Select` de Status/Imagens já
  existentes: opções "Todas" / "Sem categoria" / uma por categoria do projeto (prop
  `categories`). Filtra a lista já carregada no cliente (`visible`), sem query nova — mesmo
  princípio do filtro de Imagens atual.
- **Botão "Mudar categoria"** na barra de seleção (ao lado de Exportar/Excluir, mesma
  condição `selectedIds.size > 0`): abre um `<select>` com as categorias do projeto + opção
  "+ Criar nova categoria...". Escolhendo "Criar nova categoria...", mostra um campo de texto
  inline; confirmar primeiro chama `POST /api/projects/[id]/categories` (rota já existente,
  Task 9 da feature original) pra criar, depois aplica o `categoryId` novo aos selecionados.
  Escolhendo uma categoria já existente, aplica direto.

### 3. Rota nova: `POST /api/products/category/assign-bulk`

Mesmo padrão de `app/api/products/barcode/assign-bulk/route.ts` (rota bulk no servidor, não
loop de fetch no cliente). Corpo: `{ productIds: string[], categoryId: string | null }`.

1. Autentica (`getSessionUser`), valida que os IDs pertencem ao projeto atual
   (`getCurrentProject` + `WHERE id IN (...) AND projectId = ...`).
2. Se `categoryId` não for nulo, valida que a categoria pertence ao mesmo projeto (400 se não).
3. Para cada produto: grava `categoryId` e chama `syncCategoryReferenceSlots` (helper já
   existente) — mesma lógica que a rota de produto único (`PATCH
   /api/products/[id]/category`) já usa, sem duplicar.
4. Devolve `{ ok: true, updated: number }`.

### 4. Fix da categoria quase-duplicada

Em `lib/product-category-import.ts`, função nova (pura, testável) `findMatchingCategory`:

```ts
function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function findMatchingCategory(
  existingCategories: CategoryOption[],
  name: string
): CategoryOption | undefined {
  const normalized = normalizeCategoryName(name);
  return existingCategories.find((c) => normalizeCategoryName(c.name) === normalized);
}
```

Em `classifyProductCategories`, antes de `prisma.productCategory.upsert(...)`: chama
`findMatchingCategory(existingCategories, result.categoryName)` primeiro. Se achar, usa essa
categoria existente direto (sem upsert). Só faz `upsert`/`create` quando não achar
correspondência normalizada — nunca cria categoria nova só por diferença de espaço ou
maiúscula/minúscula. Não pega nomes genuinamente diferentes (ex.: "Cores" vs "Cores e
Acabamentos") — isso exigiria correspondência por significado, fora do escopo desta leva.

## Testes

- `findMatchingCategory`/`normalizeCategoryName`: casos de espaço duplo, maiúscula/minúscula,
  nomes realmente diferentes (não deve casar).
- `classifyProductCategories`: com uma categoria existente "Cores e Acabamentos" e a IA
  devolvendo "cores  e acabamentos" (espaço duplo, minúsculo) pra um produto, reaproveita a
  existente em vez de criar nova.
- `POST /api/products/category/assign-bulk`: aplica a categoria aos produtos do projeto;
  rejeita produto de outro projeto; rejeita categoria de outro projeto; `categoryId: null`
  limpa a categoria (mesmo efeito de "sem categoria").
- Sem teste de componente `.tsx` novo (mesma decisão de sempre neste projeto).

## Fora do escopo desta leva

- Seletor de categoria linha a linha na tabela (só em massa, pela seleção).
- Mesclar categorias já criadas.
- Correspondência por significado entre nomes de categoria diferentes (só normalização de
  espaço/maiúscula-minúscula).
- Filtro de categoria persistido na URL (os filtros de Status/Imagens hoje só alguns
  persistem via querystring — categoria fica só em estado local do componente, igual o
  filtro de Status já é hoje).
