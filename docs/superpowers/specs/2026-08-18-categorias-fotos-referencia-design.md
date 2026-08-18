# Categorias de produto com fotos de referência por categoria

## Objetivo

Hoje as imagens extras por referência visual (slots 5/6, "Imagens extras por
referência") são subidas manualmente, **uma por produto** — o operador escolhe
qual foto de outro anúncio serve de referência de estilo pra cada produto
individualmente. Isso não escala: catálogos com centenas de produtos parecidos
(ex.: dezenas de luminárias, dezenas de potes organizadores) exigem repetir o
mesmo upload várias vezes.

A ideia: agrupar produtos em **categorias** (classificadas por IA no momento
da importação da planilha), cada categoria com **suas próprias 2 fotos de
referência**, definidas uma vez pelo operador. Na aba de Imagens do produto,
em vez de subir uma foto, o operador só escolhe a categoria — todos os
produtos da mesma categoria reaproveitam a mesma referência. Isso também
abre espaço pra tornar a exportação mais rigorosa: projetos novos passam a
exigir o conjunto completo de 6 fotos (ou 4, se a categoria for marcada como
"não precisa de fotos extra") antes de exportar pro ERP.

Acompanha uma segunda peça, independente mas do mesmo pedido: um toggle de
projeto "apenas cadastro base", pra clientes que só quer título e descrição
gerados, sem passar pela etapa de imagens nem pela exigência de foto na
exportação.

## Escopo confirmado com o usuário

- **Origem da categoria**: classificada por **IA**, automaticamente, no fim
  da importação da planilha — não existe coluna nova na planilha nem etapa
  manual de atribuição obrigatória.
- **Sem confirmação humana bloqueante**: a IA já aplica a categoria na hora
  (diferente do padrão "decisão humana obrigatória" que o resto do app usa
  pra candidato do ML) — mas cada produto tem um seletor pra trocar de
  categoria a qualquer momento, e a lista de categorias do projeto é editável
  (renomear, ajustar fotos, criar categoria nova na mão).
- **Reuso entre importações**: a IA recebe a lista de categorias que já
  existem no projeto e tenta encaixar produto novo numa delas antes de propor
  categoria nova — evita duplicar categoria com nome parecido a cada import.
  Sempre atribui alguma categoria (nunca deixa de propósito um produto sem
  categoria); se nada combinar bem, cai numa categoria genérica ("Outros",
  criada automaticamente na primeira vez que for necessária).
- **Escopo por projeto**: categorias e suas fotos de referência são isoladas
  por projeto — sem lista global compartilhada entre clientes/projetos.
- **Upload manual por produto SOME**: a seção de "subir foto de referência"
  na aba de Imagens do produto deixa de existir — vira só um seletor de
  categoria. Sem escape hatch de upload avulso por produto nesta leva.
- **Quando a classificação roda**: automática, síncrona, no fim da própria
  requisição de importação (mesmo padrão que "Gerar tudo" já usa hoje pra IA
  em lote) — sem worker novo, sem tela de progresso separada.
- **Gate de exportação exigindo as 6 fotos**: vale **só pra projetos criados
  depois desta feature** — projetos que já existem hoje continuam exportando
  do jeito que já exportam (sem exigência de foto). Controlado por um campo
  no projeto (`requiresFullImageSet`), não por comparação de data espalhada
  pelo código.
- **Toggle "cadastro base"**: projeto com esse toggle ligado pula a etapa de
  imagens inteira (nem gera, nem mostra a aba) e nunca exige foto na
  exportação, mesmo sendo um projeto novo. Casamento com produto do ML e
  geração de título/descrição continuam normais — só a etapa de imagem que
  não existe pra esse tipo de projeto.

## Estado atual (achado na investigação)

- **Slots 5/6 hoje**: `app/api/products/[id]/style-reference-images/route.ts`
  recebe upload (arquivo ou link) por produto, salva em
  `ProductImage.styleReferenceUrl` e cria a linha já em `status: "generating"`.
  O worker pago (`scripts/text-image-worker.ts`) processa esses slots **na
  mesma lane paga por time** que os cards de texto (2/3) e, pra conta
  cliente, as fotos 1/4 — não existe fila separada. A elegibilidade vem de
  `pendingReferenceSlots()` (`lib/text-image-eligibility.ts`), que — diferente
  dos slots normais — **não tem timeout de abandono**: fica pendente até o
  worker revisitar o produto, sem limite de tempo.
- **Nenhum conceito de categoria existe hoje.** A coluna "Tipo de Produto" da
  planilha (`productType`) só marca variação (`relationType`), não é uma
  categoria livre.
- **Exportação hoje não exige foto nenhuma.** A elegibilidade pra exportar
  (`EXPORTABLE_WHERE` em `app/api/export/bling-api/route.ts` e equivalentes
  Olist/Bling-legado) olha só `status` do produto (`ai_approved` /
  `ready_to_export` / etc.) — a lista de imagens aprovadas
  (`approvedImageLinks()`, `lib/erp-export-shared.ts`) simplesmente entra
  vazia no payload se não houver foto.
- **`Project` não tem nenhum campo de "tipo"** hoje — só `erp` (bling/olist,
  imutável, escolhido na criação).

## Modelo de dados

```prisma
model ProductCategory {
  id                 String   @id @default(cuid())
  projectId          String
  name               String
  needsExtraPhotos   Boolean  @default(true)   // false = "não precisa de fotos extra"
  referencePhoto1Url String?
  referencePhoto2Url String?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
  project            Project          @relation(fields: [projectId], references: [id], onDelete: Cascade)
  products           ProductReview[]

  @@unique([projectId, name])
}
```

Em `Project`:
- `requiresFullImageSet Boolean @default(true)` — nasce `true`; a migration
  que adiciona a coluna já faz `UPDATE "Project" SET "requiresFullImageSet" =
  false` pra todo projeto existente ANTES dela rodar, então todo projeto novo
  criado dali em diante já exige o conjunto completo, sem tocar nos antigos.
- `baseOnly Boolean @default(false)` — toggle "apenas cadastro base".

Em `ProductReview`:
- `categoryId String?` — FK opcional pra `ProductCategory`, `onDelete:
  SetNull` (apagar categoria não apaga produto, só desvincula).

## Fluxo de import + classificação por IA

Sem mudança no loop de `importRow` (`lib/import-row.ts`) em si. Depois que a
rota de bulk import grava todas as linhas, chama uma função nova
`classifyProductCategories(projectId, productIds)`:

1. Pula inteiro se `project.baseOnly`.
2. Busca as categorias já existentes do projeto (nome + `needsExtraPhotos`).
3. Chama o modelo de texto (mesma infra de `lib/ai-copy.ts` — OpenRouter via
   `AI_API_KEY`/`AI_MODEL`, sem provedor novo) em lotes pequenos (ex.: ~30
   produtos por chamada — só nome/marca/tipo, não precisa de imagem), pedindo
   pra encaixar cada produto numa categoria existente ou propor uma nova.
4. Roda síncrono, na mesma requisição de import, antes de responder — mesmo
   padrão que `app/api/products/generate-all/route.ts` já usa pra IA em
   lote. Import fica um pouco mais lento pra planilhas grandes; aceitável
   dado que já é uma operação síncrona hoje.
5. Falha da IA (rede/rate limit) não derruba o import: produto fica com
   `categoryId: null`, tratado como "precisa de fotos extra" (mais
   restritivo) até alguém corrigir manualmente.

## Aba de Imagens do produto + rota de categoria

`components/ProductImagesPanel.tsx`: a seção "Imagens extras por referência"
(upload manual, hoje ~linhas 506-711) vira um `<select>` de categoria,
mostrando as 2 fotos da categoria escolhida como preview — ou "Essa categoria
não precisa de fotos extra" quando `needsExtraPhotos = false` (sem slot 5/6
nenhum pra ela), ou um aviso quando a categoria ainda não tem as 2 fotos
configuradas.

Rota nova `PATCH /api/products/[id]/category`, substitui
`POST`/`DELETE /api/products/[id]/style-reference-images` (removida):
- `{ categoryId }` (ou `null` pra limpar) — valida que a categoria é do mesmo
  projeto do produto.
- Categoria com `needsExtraPhotos = true` e as 2 fotos definidas: upsert dos
  slots `5-referencia-1`/`6-referencia-2` (`ProductImage`) com `status:
  "generating"` e `styleReferenceUrl` = as fotos da categoria — mesmo formato
  que a rota antiga já gravava.
- Categoria com `needsExtraPhotos = false`, sem as 2 fotos ainda, ou
  `categoryId: null`: remove os slots 5/6 existentes do produto, se houver.
- Trocar de categoria com 5/6 já gerados regenera com a referência nova
  (mesmo comportamento de hoje ao subir uma referência diferente).

**O worker (`scripts/text-image-worker.ts`) não muda** — ele já lê
`styleReferenceUrl` de `ProductImage` sem se importar de onde veio. Só troca
quem escreve nesse campo.

## Gestão de categorias

Tela nova, escopo operador + admin (não cliente) — painel no projeto aberto
em `/projects` (nova aba/seção "Categorias"), mesmo padrão do painel de Times
em `/settings`, mas por projeto. Por categoria:
- Nome (editável) e quantos produtos usam ela.
- Toggle "Não precisa de fotos extra".
- As 2 fotos de referência (upload por arquivo ou link — reaproveita a mesma
  normalização/rehost que a rota antiga de upload já tinha).
- Criar categoria manualmente.
- Trocar a foto de referência de uma categoria **regenera os slots 5/6 de
  todos os produtos que usam essa categoria** (mesmo upsert do fluxo por
  produto, aplicado em lote a todos os `productReview` com aquele
  `categoryId`).

## Gate de exportação

Função pura nova `missingRequiredImages(product, project)` em
`lib/erp-export-shared.ts` — devolve `null` (ok pra exportar) ou a lista do
que falta:
- `project.baseOnly` → sempre `null`.
- `!project.requiresFullImageSet` (projeto anterior a esta feature) → sempre
  `null` (comportamento de hoje).
- Categoria do produto com `needsExtraPhotos === false` → exige as 4 fotos
  normais aprovadas (1-4).
- Categoria com `needsExtraPhotos === true`, ou produto **sem categoria**
  (tratado como o caso mais restrito) → exige as 6 aprovadas (1-4 + 5-6).

Todas as rotas de exportação (Bling API, Olist API, Bling legado/n8n) passam
por esse mesmo gate — tanto na lista de "produtos exportáveis" que a tela
consulta (produto bloqueado aparece com o motivo, não some sem explicação)
quanto na ação de exportar de verdade (nunca deixa passar por trás, mesmo que
o operador force o clique numa seleção que inclua produto bloqueado).

## Toggle "projeto apenas cadastro base"

`Project.baseOnly`, editável na tela de configurações do projeto e como
opção já na criação. Quando ligado:
- A aba de Imagens some inteira da tela do produto.
- Import não roda a classificação por categoria pra esse projeto.
- Exportação nunca exige foto (regra do gate acima).
- Resto do fluxo (candidato ML, decisão, geração de título/descrição)
  continua normal.

## Testes

- `lib/erp-export-shared.ts`: `missingRequiredImages` — os 4 casos
  (`baseOnly` / projeto antigo (`requiresFullImageSet = false`) / categoria
  sem foto extra / categoria com foto extra, com e sem as 6 aprovadas).
- Função de classificação (a parte que decide "encaixa numa categoria
  existente vs propõe nova"), com a lista de categorias mockada — sem chamar
  a API de IA de verdade.
- Rota `PATCH /api/products/[id]/category`: troca de categoria regenera 5/6;
  categoria sem `needsExtraPhotos` remove os slots; categoria de outro
  projeto é rejeitada.
- Migration: `requiresFullImageSet` nasce `false` pra todo projeto que já
  existia antes dela rodar.
- Sem teste de componente `.tsx` novo (mesma decisão de sempre neste projeto
  — sem infraestrutura de teste de componente React).

## Fora do escopo desta leva

- Mesclar duas categorias em uma.
- Reatribuir categoria em massa pela lista de produtos (fica só por produto,
  na aba de Imagens, ou criando categoria nova).
- Cliente (role `cliente`) editar/ver categorias.
- Upload manual de referência por produto (escape hatch) — se um produto não
  se encaixa em nenhuma categoria, ele fica sem 5/6 até o operador ajustar a
  categoria dele ou criar uma nova.
- Qualquer sinal além de nome/marca/tipo pra IA classificar (ex.: imagem do
  produto) — classificação é só por texto.
