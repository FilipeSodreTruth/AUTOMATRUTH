# Catálogo Sangos por Google Drive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar um piloto completo de 239 SKUs a partir da pasta pública do Google Drive, importar uma amostra de 30 produtos com fotos já confirmadas, corrigir o vínculo Foto → Perfil e apresentar um fluxo claro até a precificação preenchida com dados explicitamente simulados.

**Architecture:** Um gerador determinístico reconcilia a planilha canônica anterior com o inventário público do Drive e produz CSV e relatório auditáveis. Um modo de importação `drive` estrito persiste os campos completos, baixa apenas as 30 fotos sorteadas por IDs Google validados, normaliza e armazena cópias privadas. Perfil e interface passam a usar o hash da foto atual como pré-requisito obrigatório; a etapa comercial só aparece após conclusão e recebe valores do snapshot importado.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript 5.7, Prisma 5/PostgreSQL, Vitest 2, `sharp`, Supabase Storage, Google Drive público sem OAuth.

## Global Constraints

- A pasta-fonte é `https://drive.google.com/drive/folders/1Z3UC0XJTxPtnb3pzUvHX5QoJCpcT-aNs`.
- `DIVULGAÇÃO` não é catálogo; as outras nove subpastas contêm 214 fotos e 239 SKUs.
- A saída possui exatamente 239 linhas, 239 SKUs únicos, 22 colunas na ordem da especificação e nenhum campo vazio.
- Os SKUs `5631`, `5632`, `9459` e `9461` são adicionados com as classificações visuais fixadas na especificação.
- Uma foto com vários SKUs é associada a todas as respectivas linhas; várias fotos do mesmo SKU são agrupadas sem duplicar a linha.
- Toda simulação é determinística e listada em `campos_simulados`; valores simulados nunca entram na decisão de oportunidade.
- O CSV armazena IDs opacos do Drive. O servidor constrói URLs somente para `drive.usercontent.google.com`; URLs arbitrárias são proibidas.
- Downloads aceitam apenas JPEG, PNG ou WebP, no máximo 12 MiB de entrada, 40 milhões de pixels e 30 segundos.
- O modo Drive elimina PDF e recorte manual; o modo PDF existente continua funcionando.
- Toda confirmação de perfil se vincula ao hash da foto atual, mesmo sem observações visuais.
- A precificação permanece invisível antes da conclusão do estudo e exibe aviso destacado quando os dados forem simulados.
- Não modificar nem versionar `Planilha sem título - Triagem_Sangos_Verao27 (1) (1).csv`, arquivos em `assets/products/` ou credenciais.

---

### Task 1: Reconciliar o Drive e gerar a planilha completa

**Files:**
- Create: `scripts/lib/google-drive-public-folder.ts`
- Create: `scripts/generate-sangos-drive-pilot.ts`
- Create: `tests/sangos-drive-pilot.test.ts`
- Create: `Catalogo_Sangos_Drive_Verao27-piloto.csv`
- Create: `Catalogo_Sangos_Drive_Verao27-reconciliacao.json`
- Read only: `Triagem_Sangos_Verao27-oportunidades.csv`

**Interfaces:**
- Produces: `extractPublicDriveEntries(html: string): DriveEntry[]`
- Produces: `listPublicDriveTree(rootFolderId: string, fetcher?: typeof fetch): Promise<DriveInventory>`
- Produces: `buildSangosDrivePilot(sourceCsv: string, inventory: DriveInventory): PilotBuildResult`
- Produces: `parsePilotCsv(text: string): string[][]` para validar o artefato de 22 colunas sem depender do parser de importação da Task 2.
- Produces: CSV com as 22 colunas e relatório JSON consumidos pelas Tasks 2 e 6.

- [ ] **Step 1: Write failing parser and reconciliation tests**

Use fixtures HTML mínimas embutidas no teste; não versionar HTML bruto do Drive. Cobrir entrada simples, foto multi-SKU, foto adicional, exclusão de `DIVULGAÇÃO`, os quatro overrides e as contagens reais esperadas:

```ts
expect(result.report).toMatchObject({
  productPhotos: 214,
  uniqueSkus: 239,
  reusedSkus: 235,
  newSkus: ["5631", "5632", "9459", "9461"],
  photosWithoutSku: [],
  skusWithoutPhoto: []
});
expect(parsePilotCsv(result.csv).slice(1)).toHaveLength(239);
expect(result.csv.split("\n")[0].split(",")).toEqual(EXPECTED_22_HEADERS);
```

Também afirmar que `3681` e `3859` apontam para o mesmo ID, que `6418` possui foto adicional e que toda linha tem 22 campos não vazios depois do parse RFC 4180.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npx vitest run tests/sangos-drive-pilot.test.ts`

Expected: FAIL porque os módulos e artefatos ainda não existem.

- [ ] **Step 3: Implement the public folder inventory parser**

Definir tipos fechados:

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
```

Validar IDs com `/^[A-Za-z0-9_-]{10,100}$/`, deduplicar por ID e lançar erro descritivo se a página pública não possuir inventário reconhecível. `listPublicDriveTree` busca a raiz e somente um nível de subpastas, com concorrência máxima 3 e timeout 30 s.

- [ ] **Step 4: Implement the deterministic spreadsheet builder**

Extrair todos os SKUs de quatro dígitos do nome do arquivo, agrupar por SKU e cruzar com as 235 linhas existentes. Usar estes overrides exatos:

```ts
const NEW_SKUS = {
  "5631": { name: "Vestido plus size manga curta", brand: "Bella Sango's", segment: "Plus Size", garmentType: "Vestido", colors: ["Preto"] },
  "5632": { name: "Vestido plus size sem manga", brand: "Bella Sango's", segment: "Plus Size", garmentType: "Vestido", colors: ["Bordô"] },
  "9459": { name: "Regata plus size", brand: "Sango's Nobre", segment: "Plus Size", garmentType: "Regata", colors: ["Verde"] },
  "9461": { name: "Blusa plus size manga curta", brand: "Sango's Nobre", segment: "Plus Size", garmentType: "Blusa", colors: ["Pink"] }
} as const;
```

Aplicar exatamente a tabela de valores comerciais da especificação. Campos factuais ausentes recebem valores piloto compatíveis, e seus nomes entram em `campos_simulados`. Usar `nenhuma` e `sem observacoes adicionais` como sentinelas definidas na especificação.

- [ ] **Step 5: Generate the real artifacts from the public Drive**

Run:

```bash
npx tsx scripts/generate-sangos-drive-pilot.ts \
  Triagem_Sangos_Verao27-oportunidades.csv \
  1Z3UC0XJTxPtnb3pzUvHX5QoJCpcT-aNs \
  Catalogo_Sangos_Drive_Verao27-piloto.csv \
  Catalogo_Sangos_Drive_Verao27-reconciliacao.json
```

Expected stdout: `214 fotos; 239 SKUs; 235 reaproveitados; 4 novos; 0 sem foto`.

- [ ] **Step 6: Verify GREEN and immutable inputs**

Run: `npx vitest run tests/sangos-drive-pilot.test.ts tests/adapt-sangos-opportunity-csv.test.ts`

Run `shasum -a 256` antes e depois sobre a planilha original, o CSV canônico anterior e os arquivos em `assets/products/`; os hashes precisam permanecer idênticos.

- [ ] **Step 7: Commit Task 1**

```bash
git add scripts/lib/google-drive-public-folder.ts scripts/generate-sangos-drive-pilot.ts tests/sangos-drive-pilot.test.ts Catalogo_Sangos_Drive_Verao27-piloto.csv Catalogo_Sangos_Drive_Verao27-reconciliacao.json
git commit -m "feat(opportunities): generate Sangos Drive pilot catalog"
```

### Task 2: Adicionar contrato Drive estrito e persistência comercial

**Files:**
- Create: `prisma/migrations/20260803190000_opportunity_drive_catalog/migration.sql`
- Modify: `prisma/schema.prisma`
- Modify: `lib/opportunities/catalog.ts`
- Modify: `lib/opportunities/create-study.ts`
- Modify: `tests/opportunity-catalog.test.ts`
- Modify: `tests/opportunity-study-route.test.ts`

**Interfaces:**
- Consumes: as 22 colunas geradas na Task 1.
- Produces: `parseDriveOpportunityCatalogCsv(text: string): DriveCatalogProduct[]`.
- Produces: `DriveCatalogProduct` com fatos, referências Drive e dados comerciais tipados.
- Produces: campos Prisma usados pelas Tasks 3 e 5.

- [ ] **Step 1: Write failing strict-catalog tests**

Cobrir CSV válido, coluna ausente, campo vazio, SKU duplicado, ID Drive inválido, foto adicional malformada, valores numéricos fora do limite e `campos_simulados` inconsistente.

```ts
expect(parseDriveOpportunityCatalogCsv(validCsv)[0]).toMatchObject({
  code: "5608",
  driveFileId: "1nG15f_JdEk8pkPqbzaOqCPffxRTyxL1D",
  commercial: {
    cost: 49.9,
    minimumPrice: 124.9,
    initialStock: 10,
    grossWeightKg: 0.55,
    packageDimensionsCm: { height: 7, width: 30, length: 38 },
    simulated: true
  }
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npx vitest run tests/opportunity-catalog.test.ts tests/opportunity-study-route.test.ts`

Expected: FAIL pela ausência do parser e dos campos persistidos.

- [ ] **Step 3: Add the database migration and Prisma fields**

Adicionar a `SourcingBatch`:

```prisma
sourceDriveFolderId String?
```

Adicionar a `SourcingItem`, reutilizando `cost`:

```prisma
composition                String?
sourceDriveFileId          String?
sourceDriveFileName        String?
sourceAdditionalPhotosJson String?
minimumPrice               Float?
initialStock               Int?
grossWeightKg              Float?
packageHeightCm            Float?
packageWidthCm             Float?
packageLengthCm            Float?
commercialDataSource       String?
```

A migration usa somente `ADD COLUMN` nullable para manter compatibilidade com estudos existentes.

- [ ] **Step 4: Implement the strict Drive parser**

Manter `parseOpportunityCatalogCsv` compatível com PDF. Criar parser Drive separado, com cabeçalho exato, normalização RFC 4180 e erro agregado:

```ts
export class DriveCatalogValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(issues.join("\n"));
  }
}
```

Limites: dinheiro `> 0 && <= 100_000_000`, estoque inteiro `1..1_000_000`, peso `0.001..1000`, dimensões `0.01..1000`, SKU `/^\d{4}$/` e Drive ID conforme a Task 1.

- [ ] **Step 5: Persist every imported field**

Estender `createOpportunityStudy` com fonte discriminada:

```ts
type OpportunityStudySource =
  | { kind: "pdf"; sourcePdfUrl: string }
  | { kind: "drive"; sourceDriveFolderId: string };
```

O modo PDF conserva o caminho atual. O modo Drive usa o parser estrito, salva todos os campos comerciais e o snapshot integral em `rawRow`. Ainda não baixar imagens nesta task; receber a preparação por dependência na Task 3.

- [ ] **Step 6: Generate Prisma and verify GREEN**

Run:

```bash
npx prisma generate
npx vitest run tests/opportunity-catalog.test.ts tests/opportunity-study-route.test.ts
npx tsc --noEmit
```

Expected: todos passam.

- [ ] **Step 7: Commit Task 2**

```bash
git add prisma/schema.prisma prisma/migrations/20260803190000_opportunity_drive_catalog/migration.sql lib/opportunities/catalog.ts lib/opportunities/create-study.ts tests/opportunity-catalog.test.ts tests/opportunity-study-route.test.ts
git commit -m "feat(opportunities): persist Drive catalog data"
```

### Task 3: Importar e armazenar as fotos do Drive sem recorte

**Files:**
- Create: `lib/opportunities/google-drive-photo.ts`
- Create: `tests/opportunity-drive-photo.test.ts`
- Modify: `lib/opportunities/create-study.ts`
- Modify: `app/api/opportunities/studies/route.ts`
- Modify: `tests/opportunity-study-route.test.ts`
- Modify: `tests/opportunity-storage.test.ts`

**Interfaces:**
- Consumes: `DriveCatalogProduct.driveFileId` e `sourceDriveFolderId` da Task 2.
- Produces: `preparePublicDrivePhoto(fileId: string, fetcher?: typeof fetch): Promise<PreparedDrivePhoto>`.
- Produces: itens selecionados já com `photoStatus = "confirmed"`, hash e evidência imutável.

- [ ] **Step 1: Write failing download boundary tests**

Cobrir ID inválido sem chamar `fetch`, URL construída internamente, redirect Google permitido, host externo rejeitado, timeout, limite de bytes antes e durante stream, magic bytes divergentes, pixels excessivos e normalização válida.

```ts
expect(driveDownloadUrl("1nG15f_JdEk8pkPqbzaOqCPffxRTyxL1D").href)
  .toBe("https://drive.usercontent.google.com/download?id=1nG15f_JdEk8pkPqbzaOqCPffxRTyxL1D&export=download");
```

- [ ] **Step 2: Run focused test and verify RED**

Run: `npx vitest run tests/opportunity-drive-photo.test.ts tests/opportunity-study-route.test.ts`

Expected: FAIL porque a fronteira Drive ainda não existe.

- [ ] **Step 3: Implement the Drive photo boundary**

Definir:

```ts
export type PreparedDrivePhoto = {
  bytes: Uint8Array;
  contentHash: string;
  width: number;
  height: number;
  contentType: "image/png";
};
```

Usar `AbortSignal.timeout(30_000)`, leitura limitada a 12 MiB, validação de magic bytes e `sharp` com `limitInputPixels: 40_000_000`, `rotate()`, `resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })` e PNG. Rejeitar saída normalizada acima de 12 MiB.

- [ ] **Step 4: Extend study creation for Drive**

No multipart, aceitar `sourceMode=drive`, `driveFolderUrl` e `csv`; rejeitar PDF junto com Drive. Extrair somente folder ID de URLs `https://drive.google.com/drive/folders/<id>`. O modo PDF mantém os campos atuais.

Selecionar a amostra antes dos downloads. Preparar no máximo três fotos simultaneamente. Pré-gerar IDs dos 30 itens, armazenar cada foto em:

```text
opportunities/<projectId>/<batchId>/items/<itemId>/evidence/<contentHash>.png
```

Criar `catalog-photo:<itemId>` e `catalog-photo-activation:<itemId>` na mesma transação que cria lote e itens. Se upload ou transação falhar, remover somente os objetos criados pela tentativa.

- [ ] **Step 5: Assert the complete Drive creation behavior**

O teste de rota deve provar:

```ts
expect(createdItem).toMatchObject({
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  photoUrl: "/api/opportunities/items/item-1/photo"
});
expect(uploadPrivateObject).toHaveBeenCalledTimes(30);
```

Também provar que um dos 30 downloads inválido impede a criação do estudo e compensa uploads anteriores.

- [ ] **Step 6: Verify GREEN**

Run:

```bash
npx vitest run tests/opportunity-drive-photo.test.ts tests/opportunity-study-route.test.ts tests/opportunity-storage.test.ts
npx tsc --noEmit
```

- [ ] **Step 7: Commit Task 3**

```bash
git add lib/opportunities/google-drive-photo.ts tests/opportunity-drive-photo.test.ts lib/opportunities/create-study.ts app/api/opportunities/studies/route.ts tests/opportunity-study-route.test.ts tests/opportunity-storage.test.ts
git commit -m "feat(opportunities): import public Drive photos"
```

### Task 4: Corrigir definitivamente o vínculo Foto → Perfil

**Files:**
- Modify: `app/api/opportunities/items/[id]/photo/route.ts`
- Modify: `app/api/opportunities/items/[id]/profile/route.ts`
- Modify: `components/opportunities/PdfPhotoCropper.tsx`
- Modify: `components/opportunities/OpportunityItemDetail.tsx`
- Modify: `tests/opportunity-profile.test.ts`
- Modify: `tests/opportunity-photo-route.test.ts`
- Modify: `tests/opportunity-ui-interactions.test.ts`
- Modify: `tests/opportunity-browser-capture.test.ts`

**Interfaces:**
- Produces: resposta de foto `{ ok, photoUrl, photoStatus, photoEvidenceHash }`.
- Consumes: `photoEvidenceHash` em toda confirmação de perfil.
- Preserva: idempotência de retry e rejeição de snapshots realmente divergentes.

- [ ] **Step 1: Write the failing recrop regression tests**

Criar sequência real no teste transacional:

```text
foto A → confirmar perfil P1 → foto B → confirmar perfil P1
```

Esperar segundo `POST /profile` com status 200, novo `profileContentHash`, `audit.photoEvidenceHash === hashB` e consultas recriadas. Adicionar teste que confirmação sem observações visuais ainda exige e grava `photoEvidenceHash`.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-browser-capture.test.ts`

Expected: FAIL com o conflito histórico reproduzido.

- [ ] **Step 3: Return the activated photo hash to the client**

Alterar a resposta de `POST /photo` para incluir `photoEvidenceHash: contentHash`. Alterar callback do cropper:

```ts
onConfirmed?: (result: { photoUrl: string; photoEvidenceHash: string }) => void;
```

Atualizar estado local de foto e hash antes de `router.refresh()`.

- [ ] **Step 4: Bind every profile confirmation to current photo evidence**

`POST /profile` passa a exigir corpo exato `{ action, profile, photoEvidenceHash }` em todas as confirmações. Dentro da transação, validar:

- `photoStatus === "confirmed"`;
- hash solicitado válido e igual a `currentPhotoEvidenceHash`;
- evidência imutável `catalog-photo` correspondente existente;
- hash da foto incluído no conteúdo e no `rawPayload` da confirmação.

O hash diferente da foto B impede colisão com P1 ligado à foto A. Retry P1 + foto B + consultas atuais idênticas continua idempotente.

- [ ] **Step 5: Verify GREEN and prerequisite integration**

Run:

```bash
npx vitest run tests/opportunity-profile.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-browser-capture.test.ts tests/opportunity-run-route.test.ts
npx tsc --noEmit
```

- [ ] **Step 6: Commit Task 4**

```bash
git add app/api/opportunities/items/[id]/photo/route.ts app/api/opportunities/items/[id]/profile/route.ts components/opportunities/PdfPhotoCropper.tsx components/opportunities/OpportunityItemDetail.tsx tests/opportunity-profile.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-ui-interactions.test.ts tests/opportunity-browser-capture.test.ts
git commit -m "fix(opportunities): bind profiles to current photo"
```

### Task 5: Transformar a tela em um fluxo claro e preencher a etapa comercial

**Files:**
- Create: `components/opportunities/OpportunityProgressSteps.tsx`
- Create: `components/opportunities/OpportunityCommercialPanel.tsx`
- Modify: `components/opportunities/OpportunityItemDetail.tsx`
- Modify: `components/opportunities/OpportunityWorkbench.tsx`
- Modify: `app/oportunidades/[id]/page.tsx`
- Modify: `tests/opportunity-ui.test.ts`
- Modify: `tests/opportunity-ui-interactions.test.ts`

**Interfaces:**
- Consumes: foto Drive, campos comerciais e `commercialDataSource` das Tasks 2 e 3.
- Produces: etapas visíveis, feedback local de perfil e formulário comercial preenchido somente quando liberado.

- [ ] **Step 1: Write failing UI behavior tests**

Cobrir:

- item Drive mostra `Foto confirmada` no cabeçalho do painel e não renderiza cropper;
- clique em perfil mostra `Confirmando…`, erro dentro do painel e sucesso `Perfil confirmado`;
- etapas indicam a primeira pendência;
- painel comercial não existe antes de estudo concluído com decisão atual;
- painel liberado recebe `defaultValue` dos campos persistidos;
- aviso `Dados simulados do piloto — não usar como decisão financeira` aparece quando a origem é simulada;
- formulário envia os valores preenchidos sem digitação manual.

- [ ] **Step 2: Run UI tests and verify RED**

Run: `npx vitest run tests/opportunity-ui.test.ts tests/opportunity-ui-interactions.test.ts`

Expected: FAIL nas novas expectativas de estado e visibilidade.

- [ ] **Step 3: Add the progress component**

Definir seis etapas fechadas:

```ts
type OpportunityStep = "photo" | "profile" | "research" | "comparables" | "result" | "pricing";
```

Renderizar rótulos `Foto`, `Perfil`, `Pesquisa`, `Comparáveis`, `Resultado`, `Precificação` com estados `completed`, `current` e `locked`, derivados apenas dos dados recebidos.

- [ ] **Step 4: Add section-local feedback and Drive photo presentation**

Separar `profileMessage`/`profileError` do aviso global. O botão usa `busy === "profile" ? "Confirmando…" : "Confirmar perfil"`. Foto confirmada usa chip verde no cabeçalho. Em item Drive, exibir nome do arquivo e `Origem: Google Drive`; não oferecer substituição por recorte PDF.

- [ ] **Step 5: Hide and prefill the commercial panel**

Extrair `OpportunityCommercialPanel`. Renderizá-lo somente quando:

```ts
item.batchStatus === "completed" &&
Boolean(item.profileConfirmationHash) &&
Boolean(parseCurrentOpportunityDecisionAudit(item.conclusion, item.conclusionReasons))
```

Passar custo, preço mínimo, estoque, peso e dimensões como `defaultValue`. Mostrar o aviso simulado antes dos campos e manter confirmação humana no submit.

- [ ] **Step 6: Update study creation UI for Drive**

Em `OpportunityWorkbench`, permitir selecionar `Fotos do Google Drive` ou `PDF`. No modo Drive, mostrar campos CSV e URL da pasta, ocultar PDF e enviar `sourceMode=drive`. No modo PDF, preservar o formulário existente.

- [ ] **Step 7: Verify GREEN**

Run:

```bash
npx vitest run tests/opportunity-ui.test.ts tests/opportunity-ui-interactions.test.ts tests/opportunity-photo-cropper.test.ts
npx tsc --noEmit
```

- [ ] **Step 8: Commit Task 5**

```bash
git add components/opportunities/OpportunityProgressSteps.tsx components/opportunities/OpportunityCommercialPanel.tsx components/opportunities/OpportunityItemDetail.tsx components/opportunities/OpportunityWorkbench.tsx app/oportunidades/[id]/page.tsx tests/opportunity-ui.test.ts tests/opportunity-ui-interactions.test.ts
git commit -m "feat(opportunities): clarify Drive pilot workflow"
```

### Task 6: Validar o piloto integrado e preparar o teste local

**Files:**
- Create: `tests/opportunity-drive-pilot-integration.test.ts`
- Modify: nenhum arquivo de produção planejado; qualquer falha deve reabrir a task proprietária antes de continuar.
- Test: all opportunity tests and full repository suite.

**Interfaces:**
- Consumes: todos os artefatos e comportamentos anteriores.
- Produces: banco migrado, build validado e localhost pronto para criar um estudo Drive novo.

- [ ] **Step 1: Add one integrated Drive-study acceptance test**

O teste deve usar CSV completo reduzido a uma fixture de 30 SKUs, fotos reais simuladas por bytes JPEG/PNG no boundary fetch e banco transacional fake. Validar criação → foto confirmada → perfil ligado ao hash → pesquisa liberada → conclusão → painel comercial preenchido. Não mockar o parser, o amostrador, o normalizador de imagem nem a lógica de pré-requisitos.

- [ ] **Step 2: Run the acceptance test and verify RED if any integration is missing**

Run: `npx vitest run tests/opportunity-drive-pilot-integration.test.ts`

Expected: se falhar, identificar a fronteira proprietária, reabrir a Task 1–5 correspondente, adicionar um teste focado e corrigir ali antes de repetir este teste até PASS.

- [ ] **Step 3: Validate the real generated artifacts**

Executar o parser Drive e o amostrador de produção sobre `Catalogo_Sangos_Drive_Verao27-piloto.csv` com seed `sangos-drive-verao27-piloto-1`. Afirmar 239 registros, 239 SKUs únicos, 22 campos não vazios e amostra de 30 SKUs únicos. Comparar o inventário público atual com o relatório commitado e interromper se as contagens mudarem.

- [ ] **Step 4: Apply the migration to the shared local-test database**

Run:

```bash
npx prisma migrate deploy
npx prisma migrate status
```

Expected: migration `20260803190000_opportunity_drive_catalog` aplicada e schema atualizado.

- [ ] **Step 5: Run all verification gates**

Run:

```bash
npx vitest run tests/opportunity-drive-pilot-integration.test.ts tests/opportunity-*.test.ts
npm test
npx tsc --noEmit
npm run build
git diff --check
```

Expected: zero falhas. Avisos preexistentes de Vite CJS e raiz com múltiplos lockfiles podem permanecer; nenhum novo warning do piloto é aceito.

- [ ] **Step 6: Start a clean local server**

Parar o processo dev anterior, remover apenas `.next`, iniciar `npm run dev` e aguardar `Ready`. Não criar, apagar nem alterar estudos existentes automaticamente. O usuário criará um novo estudo com o CSV Drive para o teste visual.

- [ ] **Step 7: Commit the final acceptance test**

```bash
git add tests/opportunity-drive-pilot-integration.test.ts
git commit -m "test(opportunities): cover Drive pilot end to end"
```

O commit contém somente o teste integrado. Correções de produção descobertas aqui pertencem ao commit da task reaberta.
