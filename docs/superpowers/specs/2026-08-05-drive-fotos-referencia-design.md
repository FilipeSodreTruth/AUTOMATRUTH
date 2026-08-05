# Fotos de referência via pasta pública do Google Drive

## Objetivo

Hoje, definir a foto de referência de IA de um produto (`ProductReview.aiReferenceImages`)
exige upload manual, um por um, ou vem automaticamente do anúncio vinculado/import do
Bling. O pedido: ao importar a planilha de produtos, o usuário também informa o link de
uma pasta do Google Drive com fotos nomeadas pelo SKU do produto — o sistema casa cada
foto com o produto de SKU correspondente e grava como referência de IA, sem precisar de
upload manual nem gastar crédito de API de IA (Claude/OpenAI) nesse passo — é casamento
de texto (nome do arquivo vs. SKU real do projeto) e download/rehost, tudo em código. A
IA só entra depois, no pipeline já existente de gerar as 4 fotos de marketing a partir
dessa referência.

## Escopo confirmado com o usuário

- **Nomenclatura real dos arquivos**: o nome do arquivo (sem extensão) É o SKU, sem nome
  de produto junto (ex.: `1300.jpg`, não `1300 - Nome do Produto.jpg` — esse formato foi
  visto numa pasta de teste inicial, mas o usuário confirmou que a pasta real usa só o
  SKU). Quando há mais de uma foto do mesmo SKU, o nome do SKU vem seguido de um sufixo
  de desambiguação de formato variável (ex.: `1300 (2).jpg`, `1300_foto2.png`) — sem
  formato fixo garantido.
- **Estrutura da pasta**: confirmada como plana (sem subpastas) na pasta de teste
  inspecionada ao vivo (`https://drive.google.com/drive/folders/1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo`,
  30 arquivos, todos na raiz). O design suporta raiz + 1 nível de subpastas (herdado do
  código reaproveitado, ver Arquitetura) mas a validação real foi feita só com estrutura
  plana.
- **Pasta deve ser pública** ("qualquer pessoa com o link") — sem OAuth, sem credencial
  do Google Cloud. Mesma abordagem já usada e validada noutra feature deste repo (ver
  Arquitetura).
- **Múltiplas fotos por SKU**: usa TODAS as que baterem (viram um array em
  `aiReferenceImages`, que já é uma lista — sem UI nova pra escolher "a melhor").
- **Guarda de sobrescrita**: só preenche produto com `aiReferenceImages` vazio E sem
  candidato ML confirmado vinculado — mesma regra já usada em `lib/bling-import.ts`.
- **Onde entra no fluxo**: campo opcional "Link da pasta do Drive" + botão "Sincronizar
  fotos do Drive" na tela `/import` (`components/SpreadsheetImportForm.tsx`), funcionando
  **independente** do botão de importar planilha — pode rodar antes, depois, ou várias
  vezes (ex.: pasta ganhou fotos novas depois do primeiro import).
- **Não é este spec**: um botão de sincronização em outras telas (ex.: dashboard),
  suporte a pasta privada/OAuth, ou trocar a foto de referência de um produto que já tem
  uma (isso é decisão manual do usuário, feita na tela do produto).

## Abordagens consideradas

1. **Portar o código já existente pro `main` (escolhida).** Existe, numa branch/worktree
   separada ainda não mergeada (`.worktrees/catalogo-drive-sangos`, feature não
   relacionada — oportunidades de catálogo), um par de módulos já funcionais e
   inspecionados ao vivo contra a pasta de teste real:
   - `scripts/lib/google-drive-public-folder.ts` — `listPublicDriveTree(rootFolderId)`:
     lista raiz + 1 nível de subpastas de uma pasta PÚBLICA do Drive, via scraping da
     página HTML de listagem (`data-id`/`data-name` e o formato do visualizador do
     Drive), sem OAuth, sem chave de API do Google.
   - `lib/opportunities/google-drive-photo.ts` — `preparePublicDrivePhoto(fileId)`:
     baixa o arquivo (`drive.usercontent.google.com/download`), valida magic bytes contra
     o `content-type` declarado, limita redirects a hosts `*.google.com`/
     `*.googleusercontent.com` (proteção contra SSRF), limita tamanho (12 MiB) e
     megapixels, normaliza pra PNG redimensionado (máx. 2048px) via `sharp` (já é
     dependência do projeto — confirmado em `package.json`, não precisa instalar nada
     novo).
   Ambos são portados (copiados e adaptados) pro `lib/` do `main` agora — a única
   dependência interna do segundo arquivo (`isDriveOpaqueId`, de `./catalog`) é um
   regex de uma linha, reimplementado localmente em vez de importar entre worktrees.
2. Esperar a branch `catalogo-drive-sangos` mergear e importar de lá. Rejeitada: trava
   esta feature no cronograma de uma feature inteira e não relacionada, ainda em
   andamento.
3. API oficial do Google Drive (OAuth/service account). Rejeitada por ora: mais robusta
   que raspar HTML, mas exige o cliente configurar credencial no Google Cloud e
   compartilhar a pasta com uma conta de serviço — trabalho de setup que a abordagem 1
   evita (e que já provou funcionar contra a pasta de teste real). Reconsiderar se a
   raspagem HTML se mostrar frágil na prática (o Drive mudar o HTML da página pública,
   por exemplo).

**Duplicação de código conhecida**: as duas branches (esta e `catalogo-drive-sangos`)
terão versões próprias (levemente adaptadas) dos mesmos ~300 linhas de utilitário Drive
até uma delas mergear primeiro. Não é para reconciliar agora — quando a outra branch
mergear, vale um follow-up pra unificar num único módulo compartilhado.

## Arquitetura

### `lib/google-drive-public-folder.ts` (novo, portado)

Cópia adaptada de `listPublicDriveTree`/`extractPublicDriveEntries` (ver Abordagens).
Interface exportada, sem mudança de forma:

```ts
export type DriveEntry = {
  id: string;
  name: string;
  mimeType: string;
  parentFolderId: string;
  parentFolderName: string;
};
export type DriveInventory = {
  rootFolderId: string;
  folders: Array<{ id: string; name: string }>;
  files: DriveEntry[];
};
export function listPublicDriveTree(rootFolderId: string, fetcher?: typeof fetch): Promise<DriveInventory>;
```

Novo, pequeno, exportado deste mesmo arquivo: `extractDriveFolderId(link: string): string
| null` — aceita tanto o link completo (`https://drive.google.com/drive/folders/<id>...`)
quanto o ID puro colado direto, pra tolerar o que o usuário colar no campo.

### `lib/google-drive-photo.ts` (novo, portado)

Cópia adaptada de `preparePublicDrivePhoto` (ver Abordagens), com `isDriveOpaqueId`
reimplementado localmente (regex `/^[A-Za-z0-9_-]{10,100}$/`, mesma regra do original).
Interface exportada sem mudança de forma:

```ts
export type PreparedDrivePhoto = {
  bytes: Uint8Array;
  contentHash: string;
  width: number;
  height: number;
  contentType: "image/png";
};
export function preparePublicDrivePhoto(fileId: string, fetcher?: typeof fetch): Promise<PreparedDrivePhoto>;
```

### `lib/drive-reference-photos.ts` (novo)

**Função pura de matching** (testável sem I/O):

```ts
export type DrivePhotoMatchResult = {
  bySku: Map<string, string[]>;      // SKU do projeto -> [driveFileId, ...] (na ordem em que apareceram)
  unmatchedFiles: string[];          // nomes de arquivo que nao bateram com nenhum SKU
  skusWithoutPhoto: string[];        // SKUs do projeto sem nenhuma foto na pasta
};

export function matchDrivePhotosToSkus(
  files: { id: string; name: string; mimeType: string }[],
  skus: string[]
): DrivePhotoMatchResult;
```

Regra de casamento (por arquivo, ignorando os que não são imagem por `mimeType`):
1. Tira a extensão do nome do arquivo.
2. Testa os SKUs do projeto do MAIS LONGO pro MAIS CURTO (evita `"130"` casar errado com
   um arquivo `"1300.jpg"` que na verdade é do SKU `"1300"`).
3. Aceita o SKU mais longo tal que o nome do arquivo (sem extensão) COMECE com esse SKU
   (comparação sem diferenciar maiúsculas/minúsculas, SKU e nome trimados) E o caractere
   seguinte, se houver, seja um separador não-alfanumérico (espaço, `_`, `-`, `(`, `.`)
   — ou não haja caractere nenhum (nome do arquivo é exatamente o SKU).
4. Sem SKU candidato que passe nas regras acima → arquivo entra em `unmatchedFiles`.
5. SKU do projeto que não apareceu em nenhum arquivo → entra em `skusWithoutPhoto`.

**Orquestrador (I/O)**:

```ts
export type SyncDriveReferencePhotosResult = {
  matched: number;       // produtos que GANHARAM foto nesta rodada
  alreadyHadPhoto: number; // produtos com match mas que ja tinham referencia (guarda, nao sobrescreveu)
  skusWithoutPhoto: string[];
  unmatchedFiles: string[];
  errors: Array<{ sku: string; error: string }>; // falha ao baixar/subir foto de um SKU especifico
};

export async function syncDriveReferencePhotos(
  projectId: string,
  driveFolderLink: string
): Promise<SyncDriveReferencePhotosResult>;
```

Passo a passo:
1. `extractDriveFolderId(driveFolderLink)` — erro claro se o link não for reconhecido.
2. `listPublicDriveTree(folderId)`.
3. Busca todo `ProductReview` do projeto (`id`, `sku`, `aiReferenceImages`, `decisions`
   mais recente) — mesmo padrão de query do `lib/bling-import.ts`.
4. `matchDrivePhotosToSkus(inventory.files, skus do projeto)`.
5. Para cada SKU com match: se o produto JÁ tem `aiReferenceImages` preenchido OU tem
   decisão `confirmed` com `candidateId` — pula (conta em `alreadyHadPhoto`), mesma
   guarda de `lib/bling-import.ts`. Senão: baixa cada foto (`preparePublicDrivePhoto`),
   sobe pro Storage (`uploadImage`, mesmo padrão de `rehostReviewImage` no import do
   Bling), grava `aiReferenceImages` (array com todas as URLs) + `aiReferenceSource:
   "own"` + reseta `imageArtDirection`/`imageArtDirectionAt` (igual aos outros 5 pontos
   de escrita desses campos já fazem). Falha ao baixar/subir UMA foto específica vira
   entrada em `errors`, não derruba o restante da sincronização.

### `app/api/products/drive-photos-sync/route.ts` (novo)

`POST { driveFolderLink: string }` — projeto vem de `getCurrentProject(user)` (mesmo
padrão de `app/api/import/bling/route.ts`). Chama `syncDriveReferencePhotos` e devolve o
resultado. Sem gate de conta cliente adicional além do que `gateProjectMutation` já
cobre (mesmo padrão das outras rotas de mutação).

### `components/SpreadsheetImportForm.tsx` (editado)

Novo campo de texto "Link da pasta do Drive (opcional)" + botão "Sincronizar fotos do
Drive", num painel separado do formulário de planilha (não faz parte do `submit()` da
planilha — ação independente, own loading/result state). Ao clicar, `POST` na rota nova
e mostra o resumo: quantos produtos ganharam foto, SKUs sem foto na pasta (truncado tipo
`notFoundCodes` do import do Bling, máx. 10 + "e mais N"), arquivos não reconhecidos
(mesmo truncamento).

## Testes

- `matchDrivePhotosToSkus` (função pura, `tests/drive-reference-photos.test.ts`): match
  exato (`"1300.jpg"` → SKU `"1300"`), match com sufixo (`"1300 (2).jpg"`,
  `"1300_foto2.png"`), SKU curto não colide com SKU mais longo (`"130"` vs arquivo
  `"1300.jpg"` não deve casar com o SKU `"130"` se `"1300"` também existir no projeto),
  arquivo sem SKU correspondente vira `unmatchedFiles`, SKU sem foto nenhuma vira
  `skusWithoutPhoto`, arquivo com `mimeType` de pasta é ignorado.
- `extractDriveFolderId`: link completo, link com parâmetros extras, ID colado puro,
  texto que não é link nem ID (retorna `null`).
- Sem teste de integração real contra o Drive (a pasta de teste é externa, não
  reproduzível em CI) — o `preparePublicDrivePhoto`/`listPublicDriveTree` portados já
  foram validados ao vivo durante o brainstorming desta sessão.
- Sem teste dedicado pra `syncDriveReferencePhotos` nem pra rota de API (mesmo padrão já
  aceito neste projeto pra orquestradores com I/O pesado — ver `lib/bling-import.ts`, que
  tem teste, mas as rotas puramente-integração deste repo geralmente não têm).

## Fora do escopo desta sessão

- Botão de sincronização em outras telas além de `/import`.
- Suporte a pasta privada (OAuth/service account) — abordagem 3 nas Abordagens.
- Reconciliar a duplicação de código com a branch `catalogo-drive-sangos` quando ela
  mergear.
- Re-sincronizar fotos de produto que JÁ tem `aiReferenceImages` (troca é sempre manual,
  na tela do produto).
