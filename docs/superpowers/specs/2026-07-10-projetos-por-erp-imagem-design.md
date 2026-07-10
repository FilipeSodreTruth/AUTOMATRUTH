# Design — Projetos por ERP (Bling vs Olist) + teto de imagem por ERP

Data: 2026-07-10
Status: aprovado (aguardando revisão da spec antes do plano)

## Contexto e problema

Hoje o AUTOMATRUTH assume, implicitamente, **origem Mercado Livre → destino Bling**. A integração
Olist (Tiny v3) já está mergeada em `origin/main`, mas foi construída como **destino sobreposto**: o
mesmo `Project` podia ter `blingApp` e `olistApp` ao mesmo tempo, exportando para os dois. `Project` não
tem nenhum campo que declare a que ERP ele pertence; `Setting.defaultExportTarget` é um singleton global
com default `"bling"`.

O gatilho desta mudança é um limite concreto: **o Olist aceita imagens de até 2 MB; o Bling aceita até
3 MB**, e o pipeline de imagem hoje gera com teto fixo de ~2,9 MB (calibrado para o Bling). Precisamos que
projetos Olist gerem imagens dentro de 2 MB. Como o teto de imagem precisa estar decidido no **momento da
geração** (muito antes do export), a solução exige que o projeto saiba a que ERP pertence desde a criação.

## Decisões fixas (tomadas no brainstorming)

1. **Cada projeto pertence a exatamente um ERP** (`bling` ou `olist`). Nunca os dois. Uma única versão de
   cada imagem por produto.
2. **O ERP é escolhido no formulário de criação do projeto** (seletor explícito Bling/Olist) e é
   **imutável** depois. Quem errar cria outro projeto (projetos nascem vazios).
3. **Projetos Olist são sempre novos.** Todos os projetos existentes são/permanecem Bling. Sem backfill de
   Olist, sem recompressão de imagens antigas.
4. **Tetos de imagem:** Bling = `2_900_000` bytes (mantém o atual); Olist = `1_900_000` bytes (margem de
   ~5% sob os 2 MB, para absorver diferenças de contagem/overhead da API do Tiny).
5. **Fotos dos slots 1/4** (robô Codex) passam a ser **normalizadas para 1200×1200** no upload, além de
   comprimidas para caber no teto do ERP. Isso fecha o ponto cego atual (upload de PNG cru sem limite) e
   alivia o consumo de Storage do Supabase.
6. **A separação é filtro de visualização, não isolamento de dados.** Mesmo banco, mesmas tabelas, mesmo
   pipeline; o `erp` do projeto filtra o que aparece e parametriza o teto.

## Arquitetura

### 1. Modelo de dados

`Project` ganha um campo:

```prisma
erp String @default("bling")   // "bling" | "olist"
```

- String (não enum Prisma), seguindo a convenção já usada no schema (`role`, `source`,
  `ExportStatus.target`).
- Default `"bling"` → **todos os projetos existentes viram Bling na própria migração**, sem backfill.
- Definido na criação, **sem endpoint de troca** (imutável pela aplicação).

`Setting.defaultExportTarget` fica **obsoleto**: o único consumidor real
(`app/api/n8n/products/[id]/export/route.ts`) passa a usar `product.project.erp`. O campo é **removido do
form de Settings** nesta entrega; a coluna do schema pode ser removida numa limpeza posterior.

Nada de `ProjectBlingApp` / `ProjectOlistApp` muda: continuam relações 1-1 opcionais. A exclusividade (um
projeto nunca conecta os dois) é garantida pela UI (só oferece o painel do ERP do projeto) e pela guarda
nas rotas de export (abaixo), não por constraint de banco.

### 2. Fonte única do teto — `lib/image-budget.ts` (novo)

Módulo **leve** (só depende de `sharp`; nada de fontes/satori/resvg):

```ts
export type Erp = "bling" | "olist";
export const IMAGE_MAX_BYTES: Record<Erp, number> = {
  bling: 2_900_000,
  olist: 1_900_000,
};

// Normaliza e faz fallback para bling — qualquer caminho que esqueça o erp
// se comporta exatamente como hoje (garantia de zero regressão).
export function imageBudget(erp: string | null | undefined): number;

// Movida de card-compositor.ts; maxBytes vira parâmetro (era a const MAX_BYTES fixa).
// Mesma escada de qualidade JPEG [92,85,80,72,65,55].
export function encodeWithinBudget(
  png: Buffer,
  maxBytes: number,
): Promise<{ bytes: Buffer; contentType: "image/png" | "image/jpeg"; ext: "png" | "jpg" }>;

// Para os slots 1/4: resize 1200x1200 cover + encodeWithinBudget.
export function normalizeUploadedImage(
  bytes: Uint8Array,
  maxBytes: number,
): Promise<{ bytes: Buffer; contentType: "image/png" | "image/jpeg"; ext: "png" | "jpg" }>;
```

**Por que mover `encodeWithinBudget` para cá:** `lib/card-compositor.ts` faz `readFileSync` de fontes e
importa satori/resvg no load. A rota de upload não pode arrastar esse peso. Extrair a função para um módulo
sem dependências pesadas permite que tanto o worker de cards quanto a rota de upload a consumam.

### 3. Fluxo do teto até os dois finalizadores de imagem

```
Project.erp ("bling" | "olist")
   │
   ├─ worker cards 2/3: query traz project.erp → imageBudget() → renderInfoCard/finalizeAiCard(maxBytes) → encodeWithinBudget
   │
   └─ POST /api/images/upload (fotos 1/4): projectId do token → project.erp → imageBudget() → normalizeUploadedImage(maxBytes) → encodeWithinBudget
```

**Slots 2/3 — `scripts/text-image-worker.ts` + `lib/card-compositor.ts`:**
- O `include` da query do worker já traz `project: { select: { ... } }`; adicionar `erp`.
- No ponto de finalização: `const maxBytes = imageBudget(product.project?.erp)`.
- `renderInfoCard(opts: { scene; artDirection; slot; maxBytes })` — `maxBytes` entra no objeto de opções.
- `finalizeAiCard(imageBytes, maxBytes)` — segundo parâmetro.
- Ambos repassam para `encodeWithinBudget` (agora importado de `lib/image-budget.ts`). A const local
  `MAX_BYTES` em `card-compositor.ts` é removida. `SIZE = 1200` permanece (reexportado ou duplicado
  conforme conveniência).
- O worker já grava `storagePath` com extensão dinâmica; nada muda no Storage.

**Slots 1/4 — `app/api/images/upload/route.ts` (fecha o ponto cego):**
- Entre o decode do base64 e o `uploadImage`, buscar `project.erp` (a rota já tem `payload.projectId`;
  um `select` a mais na query do produto que já existe) e chamar
  `normalizeUploadedImage(bytes, imageBudget(erp))`.
- `storagePath` e `contentType` passam a vir do retorno (`.png` ou `.jpg`) em vez de fixos em `.png` /
  `image/png` — mesmo padrão que o worker já usa.
- Ao trocar de extensão num re-upload do mesmo slot (ex.: antes `.png`, agora `.jpg`), deletar best-effort
  o arquivo antigo da outra extensão para não deixar órfão no Storage.
- **Único choke point:** vale para o robô atual, robôs futuros e qualquer cliente do endpoint. O robô
  continua "burro" (nenhum deploy na máquina do operador). Custo de ~100–300 ms de `sharp` por upload é
  irrelevante numa rota que já faz round-trip com o Supabase.

**Export:** nada muda. Tanto `bling-api-export.ts` (`imagensURL`) quanto `olist-api-export.ts`
(`anexos[].url`) enviam **URLs** do Storage; os ERPs baixam de lá. Garantir o teto no momento em que o
arquivo entra no Storage cobre o export inteiro.

### 4. UI — duas abas separadas

**Listagem/criação (`app/projects/page.tsx`, `components/ProjectsBoard.tsx`):**
- Duas abas no topo — "Projetos Bling" e "Projetos Olist" — filtrando por `Project.erp`, com a aba ativa
  persistida na URL (`?erp=olist`) para deep-link e refresh.
- O form "Novo projeto" ganha um **seletor de ERP** (Bling/Olist) além de name + description. O `POST
  /api/projects` passa a aceitar e gravar `erp` (validado contra `["bling","olist"]`, default `"bling"`).

**Detalhe do projeto:** renderiza **apenas** o painel do seu ERP — `BlingProjectPanel` **ou**
`OlistProjectPanel`, nunca os dois. Badge do ERP no header do projeto.

**Worklist (`components/products/ProductsWorklist.tsx`):** recebe `erp` via props (a página server-side já
carrega o projeto) e renderiza **só** o botão/hook do ERP correspondente; o hook do outro ERP nem é
montado. "Baixar planilha" (CSV Bling) só aparece em projetos Bling.

**Sidebar (`components/AppShell.tsx`):** os itens `/bling` e `/olist` permanecem (páginas de gestão de
conexão/ajuda); cada uma lista apenas os projetos do seu ERP.

**Guarda nas rotas de export (`/api/export/bling-api`, `/api/export/olist-api`):** se `project.erp` não
bate com o destino da rota, responder **409** com mensagem clara. Barato e elimina qualquer inconsistência.

## Compatibilidade e migração

- **Zero regressão Bling:** default do campo = `"bling"`; fallback do `imageBudget` = 2,9 MB; escada de
  compressão idêntica. Projeto Bling gera bytes idênticos aos de hoje — exceto os slots 1/4, que passam a
  ser normalizados (para Bling o teto de 2,9 MB raramente aperta; o resize 1200×1200 é o mesmo padrão dos
  cards e é desejável para uniformizar/aliviar Storage).
- **Imagens antigas:** não são recomprimidas. Projetos Olist são novos, então geram já sob o teto de
  1,9 MB desde a primeira imagem.
- **Sem envs novas:** tetos são constantes em `lib/image-budget.ts`.
- **`TEXT_CARD_MODE` intocado:** os modos `composite` e `ai` convergem no mesmo `encodeWithinBudget`.

### Ordem de deploy (cada passo é deployável sozinho)

1. Migração (`Project.erp`) + `lib/image-budget.ts` + threading do `maxBytes` no worker e no compositor.
   Comportamento idêntico ao atual (tudo cai no default `bling`).
2. UI das abas + seletor de ERP na criação + guardas 409 nas rotas de export + remoção do
   `defaultExportTarget` do form.
3. Normalização dos slots 1/4 no `POST /api/images/upload`.

## Pré-requisito operacional (fora do escopo de código)

O checkout local está na branch `feat/relatorio-imagens-pagas`, ~40 commits atrás de `origin/main` (onde a
Olist já vive). A implementação parte de `origin/main` atualizado, em branch nova. Atualizar o checkout é
o primeiro passo do plano de implementação, não desta spec.

## Arquivos-chave

- `prisma/schema.prisma` — campo `Project.erp` + migração aditiva.
- `lib/image-budget.ts` — **novo**; tetos, `imageBudget`, `encodeWithinBudget` (movida), `normalizeUploadedImage`.
- `lib/card-compositor.ts` — remove `MAX_BYTES`, importa `encodeWithinBudget`, `maxBytes` em
  `renderInfoCard`/`finalizeAiCard`.
- `scripts/text-image-worker.ts` — traz `project.erp` na query; passa `maxBytes`.
- `app/api/images/upload/route.ts` — normaliza os slots 1/4 (o ponto cego).
- `app/api/projects/route.ts` + `components/ProjectsBoard.tsx` + `app/projects/page.tsx` — seletor de ERP
  na criação e as duas abas.
- `components/products/ProductsWorklist.tsx` — botão de export único por ERP.
- `app/api/export/bling-api/route.ts` + `app/api/export/olist-api/route.ts` — guarda 409 por ERP.
- `components/SettingsForm.tsx` — remove `defaultExportTarget`; `app/api/n8n/products/[id]/export/route.ts`
  passa a usar `product.project.erp`.

## Fora de escopo

- Remoção da coluna `Setting.defaultExportTarget` do banco (limpeza posterior).
- Recompressão/normalização de imagens já existentes.
- Modo "app da empresa" para Olist (Olist é sempre credencial do cliente, como já implementado).
- Qualquer isolamento físico de dados por ERP.
