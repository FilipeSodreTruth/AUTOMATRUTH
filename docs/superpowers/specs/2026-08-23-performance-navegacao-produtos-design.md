# Performance e feedback de navegação nas telas de produto

## Objetivo

Navegar no AutomaTruth demora e o app não avisa que está carregando. Em
projetos grandes, abrir `/products` ou a página de um produto leva de 13 a 30
segundos, e nesse intervalo o navegador continua mostrando **a tela anterior,
parada** — o operador não sabe se o clique pegou.

São três causas independentes, todas medidas contra o banco de produção em
2026-08-23 (scripts de diagnóstico temporários, já removidos). Este documento
registra os números, a correção de cada frente e como conferir o ganho.

## Medições (projeto Comel, 998 produtos — o maior do banco)

| consulta | tempo | payload |
| --- | --- | --- |
| `getProductQueue` atual | 21–30 s | 11,38 MB |
| mesma consulta com `select` enxuto | **1,1 s** | **2,88 MB** |

**18,8× mais rápida, 4× menor.** Escala com o tamanho do projeto: Pet City
(300 produtos) leva 13 s / 6,27 MB. Projetos pequenos não sofrem — o problema
aparece a partir de algumas centenas de produtos.

Peso por campo, medido em 400 candidatos reais (`MercadoLivreCandidate`):

| campo | fatia do payload | usado pela lista? |
| --- | --- | --- |
| `rawData` | 57,9 % | não |
| `attributes` | 28,5 % | não |
| `pictures` | 6,9 % | não |
| `conflicts` + `warnings` | 0,9 % | **sim** (tooltip de confiança) |

Ou seja: **93 % do que trafega é descartado** — sai do Postgres, atravessa o
Node, vira stream RSC e chega no navegador pra não ser lido.

## Frente 1 — `select` enxuto em `productInclude`

`lib/product-queue.ts:11` usa `include: { candidate: true }`, que traz a linha
inteira do candidato. A lista consome do candidato apenas `conflicts` e
`warnings` (`components/products/ProductsWorklist.tsx:73`, função
`confidenceReason`).

Trocar por `select` explícito nas duas relações que carregam candidato
(`decisions[].candidate` e `candidates[]`):

```ts
const candidatoEnxuto = { select: { id: true, conflicts: true, warnings: true } };
```

`aiGenerations` continua com `titleSeo` **e** `descriptionHtml`: os dois juntos
pesam 63 KB no projeto Comel (49 gerações) — irrelevante, e `descriptionHtml`
é lido pra decidir `hasAi` (`ProductsWorklist.tsx:656`). `images` e `category`
já usam `select` e ficam como estão.

**Risco**: `QueueProduct` é um tipo derivado (`Awaited<ReturnType<...>>`), então
estreitar o `select` estreita o tipo e o `tsc` aponta qualquer consumidor que
lia um campo removido. Os consumidores conhecidos são `ProductsWorklist` e
`app/products/[id]/page.tsx` (que a Frente 2 tira do caminho). Rodar
`npx tsc --noEmit` é a verificação — não existe acesso dinâmico por string a
esses campos.

## Frente 2 — página do produto para de carregar a fila inteira

`app/products/[id]/page.tsx:90` chama `getProductQueue(product.projectId)` — os
mesmos 11 MB e ~21 s — e usa **exclusivamente `{ id, status }`** de cada linha
(`:91`), pra montar anterior/próximo e contar pendentes. Abrir um único produto
paga o custo do projeto inteiro; é o pior ofensor do "demora pra trocar de
tela", porque acontece a cada produto aberto.

Nova função em `lib/product-queue.ts`, ao lado da atual:

```ts
// So a ordem da fila: prev/next e contagem de pendentes na pagina do produto.
// Mesma regra de pais/variacoes de getProductQueue, sem relacao nenhuma.
export async function getQueueOrder(projectId: string): Promise<{ id: string; status: string }[]>
```

A regra de ordenação (pais + simples, e as variações só dos pais que não clonam)
é a mesma de `getProductQueue` e **precisa continuar igual** — se divergir, o
"próximo" da página do produto passa a pular itens que a lista mostra. Extrair
a regra numa função privada compartilhada pelas duas evita esse drift.

## Frente 3 — feedback de navegação (`useLinkStatus`, não `loading.tsx`)

O app tem **27 páginas e zero `loading.tsx`**. Sem esse arquivo o App Router não
cria fronteira de Suspense: o Next segura a navegação no servidor e o navegador
mantém a tela antiga até o RSC chegar inteiro. Não é falta de spinner — é a
ausência do ponto de entrada que renderiza o estado "carregando".

**O desenho original previa `app/loading.tsx`; na implementação isso foi
descartado.** O `AppShell` (sidebar + topbar) é renderizado **dentro de cada
página**, não num `layout.tsx` — então um `loading.tsx` na raiz substituiria a
tela inteira, sidebar inclusive, e a cada navegação a barra lateral sumiria e
voltaria. O remédio seria mover o `AppShell` pra um layout: refactor grande, em
27 páginas, por um ganho que não é de performance.

Em vez disso, `components/AppShell.tsx` ganhou `<NavPending />`, um componente
de 4 linhas que usa `useLinkStatus` (Next 15.3+, disponível na 15.5.18 do repo)
**dentro** de cada `<Link>` da navegação — sidebar e topbar mobile. Assim que o
item é clicado ele mostra um spinner e continua mostrando até a tela nova
chegar. Nada pisca, e o clique passa a ter resposta imediata.

Mesmo com as Frentes 1 e 2, sempre vai existir alguma espera — esta frente é a
única que resolve o "não sei se cliquei", e por isso vale sozinha.

## Ordem e verificação

1. Frente 3 primeiro: é isolada, sem risco de tipo, e melhora a percepção
   mesmo antes de qualquer ganho de tempo.
2. Frente 1: maior retorno por linha mexida.
3. Frente 2: depende da regra compartilhada estar extraída.

Depois de cada frente, medir de novo o mesmo par (tempo, MB) no projeto Comel e
anotar no `HANDOFF.md`. Alvo: `/products` abaixo de 2 s e a página do produto
sem dependência do tamanho do projeto.

## Resultado medido (2026-08-23, depois da implementação)

Telas cronometradas ponta a ponta contra o dev server, autenticado como admin,
no projeto Comel (998 produtos), média de 3 rodadas com as rotas já compiladas:

| tela | antes | depois |
| --- | --- | --- |
| `/products` | 8.211 ms / 15,4 MB | **~2.300 ms / 4,5 MB** |
| `/products/[id]` | 9.207 ms | **~2.000 ms** |
| `/precificacao` | 2.469 ms | **~1.520 ms** |
| `/settings` | 1.771 ms | **1.140 ms** |

Nas consultas isoladas:

| consulta | antes | depois |
| --- | --- | --- |
| `getProductQueue` | 21.000 ms / 11,38 MB | **1.600 ms / 1,47 MB** |
| ordem da fila (pág. do produto) | 21.000 ms / 11,38 MB | **220 ms / 59 KB** |

As outras 16 telas já respondiam abaixo de 1,5 s e não foram tocadas.

### O que foi além do desenho original

- **Escalares do `ProductReview`**: o `include` de topo trazia a linha inteira,
  com `rawSpreadsheetData` (68,6% dos escalares, 1,2 MB no Comel), `linkParse` e
  `imageArtDirection` — nenhum lido por tela de lista. Virou `select` com os 16
  campos que a lista usa, no mesmo padrão do `queueSelect` que já existia no
  arquivo. Sozinho isso levou o payload de 3,76 MB para 1,47 MB.
- **`resolveCandidateMainLink`** passou a aceitar candidato enxuto (sem
  `rawData`). Verificado antes de mexer: dos **49.367 candidatos do banco, zero**
  dependem do `rawData` pro link — todos têm `permalink`, `mlItemId` ou
  `mlProductId` próprio.
- **`pictures`/`imageUrl` do candidato ficaram no `select`**: o `tsc` apontou que
  o `TextEditModal` (botão "criar foto no GPT") lê esses campos. Sem o typecheck
  isso teria virado bug em produção, não erro de compilação.
- **`Promise.all`** em `/products`, `/settings` e `/precificacao`: as consultas
  independentes rodavam em série, somando idas e voltas até o Supabase.

## Fora de escopo

- Paginação / virtualização da lista de produtos. Com 1,47 MB e 1,6 s de
  consulta a tela volta a ser usável; o que sobra dos ~2,3 s de `/products` é
  renderizar 998 linhas, e paginar muda o fluxo de trabalho do operador (seleção
  em massa, filtros que hoje varrem tudo no cliente) — decisão de produto, não
  de performance.
- Cache/revalidação de RSC entre navegações.
- Índices novos no Postgres — o gargalo medido é volume de dado trafegado, não
  falta de índice. Reavaliar só se sobrar lentidão depois da Frente 1.
- Otimizar `/precificacao` além do `Promise.all`. O que sobra ali é uma consulta
  encadeada (`latestResultByProduct` depende de `pricingProducts`) com 30
  concorrentes por resultado — mexer nisso pede investigação própria.
