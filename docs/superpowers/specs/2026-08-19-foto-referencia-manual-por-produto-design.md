# Foto de referência manual por produto (escape hatch da categoria)

## Objetivo

Categorias agrupam produtos parecidos sob 2 fotos de referência únicas
(slots 5/6). Isso funciona bem pra catálogos homogêneos, mas categorias
amplas demais (ex.: "smartwatch") reúnem produtos visualmente muito
diferentes — nenhuma foto de referência única serve pra todos os produtos
da categoria.

Esta feature reintroduz, produto a produto, a possibilidade de sair do
modo "categoria" e definir 2 fotos de referência só daquele produto — sem
afetar os outros produtos da mesma categoria. Reverte parcialmente a
decisão anterior ("sem escape hatch de upload avulso por produto", spec
`2026-08-18-categorias-fotos-referencia-design.md`) — o gatilho pra essa
mudança foi o caso real do usuário com a categoria smartwatch.

## Escopo confirmado com o usuário

- **Terceira opção no seletor de categoria do produto**: além de "Sem
  categoria" e a lista de categorias do projeto, o seletor ganha "Foto
  manual". As três opções são mutuamente exclusivas — mudar pra qualquer
  uma delas desfaz a anterior.
- **Origem das 2 fotos no modo manual**: upload de arquivo E escolher entre
  as fotos do anúncio ML vinculado ao produto (quando existir) — as duas
  opções convivem lado a lado pra cada uma das 2 fotos, não é uma ou outra.
  Sem anúncio vinculado, só upload.
- **Independência entre os 2 slots**: diferente da categoria (que só aplica
  quando as 2 fotos estão definidas), no modo manual cada slot é
  independente — subir só a foto 1 já gera o slot 5; o slot 6 fica
  pendente até a foto 2 ser definida.
- **Persistência ao trocar de modo**: as fotos manuais definidas ficam
  guardadas no produto mesmo se o operador trocar pra categoria ou sem
  categoria depois — se voltar pro modo manual, as fotos que já tinha
  subido reaparecem (não precisa subir de novo).
- **Sem suporte em massa nesta leva**: o botão "Mudar categoria" em
  `/products` (reatribuição em massa) continua só com categoria/sem
  categoria — "foto manual" só está disponível produto a produto, na aba
  de Imagens.
- **Gate de exportação (6 fotos, projetos novos)**: não muda — ele valida
  presença de `ProductImage` nos slots 5/6, independente de vir de
  categoria ou de modo manual.

## Modelo de dados

`ProductReview` ganha 3 campos novos:

- `manualReferenceMode: Boolean @default(false)`
- `manualReferencePhoto1Url: String?`
- `manualReferencePhoto2Url: String?`

Estado do produto em relação a slots 5/6 é sempre um destes três,
derivados de `categoryId` + `manualReferenceMode`:

| Estado | `categoryId` | `manualReferenceMode` |
|---|---|---|
| Sem categoria | `null` | `false` |
| Categoria | preenchido | `false` |
| Foto manual | `null` | `true` |

Ativar "foto manual" limpa `categoryId` (mesmo efeito de sync que "sem
categoria" tem hoje, antes de aplicar as fotos manuais already
guardadas). Escolher uma categoria limpa `manualReferenceMode` para
`false`. As URLs manuais (`manualReferencePhoto1Url`/`2Url`) nunca são
apagadas por uma troca de modo — só são sobrescritas por um novo upload/
escolha, ou lidas de novo quando o modo manual é reativado.

## API

### `PATCH /api/products/[id]/manual-reference-mode`

Body: `{ enabled: boolean }`.

- `enabled: true` → seta `manualReferenceMode = true`, `categoryId = null`
  no `ProductReview`; re-sincroniza os slots 5/6 a partir de
  `manualReferencePhoto1Url`/`2Url` já guardados (se houver).
- `enabled: false` → seta `manualReferenceMode = false`; limpa os slots
  5/6 existentes (mesmo comportamento de "sem categoria" hoje). Não
  apaga as URLs manuais guardadas.

Mesmas checagens de acesso/gate que `PATCH /api/products/[id]/category`
já tem hoje (`ensureAccess` + `gateProjectMutation`).

### `POST /api/products/[id]/manual-reference-photo`

Body (multipart OU JSON):
- `slot: "1" | "2"` (obrigatório)
- Upload de arquivo (`file`, multipart) **ou** `sourceUrl` (JSON, uma das
  URLs das fotos do anúncio ML vinculado)

Fluxo: valida acesso + gate + que o produto está em `manualReferenceMode`;
se `file`, re-hospeda no Supabase (mesmo helper que
`reference-photo/route.ts` já usa); se `sourceUrl`, valida que é uma das
fotos do anúncio vinculado ao produto antes de re-hospedar. Grava a URL
resultante em `manualReferencePhoto1Url` ou `2Url` (conforme o slot) e
upserta o `ProductImage` daquele slot (`5-referencia-1`/`6-referencia-2`,
`status: "generating"`, `styleReferenceUrl` = URL nova, limpa
`rejectionReason`/`error`) — mesma primitiva de upsert que
`syncCategoryReferenceSlots` já usa por slot, agora extraída pra uma
função compartilhada de menor nível em `lib/product-category-images.ts`
(ex.: `upsertReferenceSlot(productId, slot, url)` /
`clearReferenceSlot(productId, slot)`), reaproveitada tanto pelo fluxo de
categoria quanto pelo manual.

## UI (`components/ProductImagesPanel.tsx`)

O `<select>` de categoria (linhas ~487-500 hoje) ganha uma opção extra
`<option value="manual">Foto manual</option>`, entre "Sem categoria" e a
lista de categorias. No `onChange`:
- `value === ""` → PATCH categoria com `categoryId: null` (como hoje).
- `value === "manual"` → PATCH `manual-reference-mode` com
  `enabled: true`.
- qualquer outro valor → PATCH categoria com esse `categoryId` (como
  hoje; se o produto estava em modo manual, o backend já limpa
  `manualReferenceMode`).

Quando `manualReferenceMode` ativo, a seção abaixo do seletor renderiza 2
caixinhas (mesmo componente visual que as fotos de categoria em
`/categorias` usam), uma por slot. Cada caixinha tem:
- Botão de upload de arquivo (`POST manual-reference-photo` com `file`).
- Se o produto tiver anúncio ML vinculado com fotos (`referencePhotos`,
  já buscado hoje pra alimentar o `ReferencePhotoPicker` — precisa virar
  prop nova de `ProductImagesPanel`, repassada de
  `ProductImagesSection.tsx`): botão "Escolher do anúncio" que abre uma
  grade dessas fotos (mesmo estilo de grade do `ReferencePhotoPicker.tsx`)
  pra clicar e usar como `sourceUrl`.
- Preview da foto atual (se `manualReferencePhoto{slot}Url` setado) ou
  placeholder vazio.

Sem anúncio vinculado (`referencePhotos` vazio), só o botão de upload
aparece.

## Fora de escopo (adiado)

- Reatribuição em massa pra modo manual em `/products`.
- Apagar/desfazer uma foto manual já definida sem trocar de modo (por
  ora, só sobrescrever com um novo upload/escolha).
