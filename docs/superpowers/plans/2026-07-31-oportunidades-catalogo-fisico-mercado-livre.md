# Oportunidades de Catálogo Físico no Mercado Livre Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar um piloto admin-only que sorteia 30 roupas do catálogo físico, pesquisa sinais oficiais e públicos do Mercado Livre, permite revisar comparáveis e produz decisões auditáveis sem estimar vendas inexistentes.

**Architecture:** Evoluir `SourcingBatch`/`SourcingItem` e a extensão Truth Capture em vez de criar uma segunda infraestrutura. Separar importação/amostra, evidências imutáveis, curadoria de comparáveis e classificação determinística; a IA pode sugerir atributos visuais, mas nunca decide a oportunidade.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript 5.7, Prisma 5/PostgreSQL, Vitest 2, Supabase Storage, Chrome Extension Manifest V3, API oficial Mercado Livre, `pdfjs-dist` no cliente para renderizar páginas do catálogo.

## Global Constraints

- Mercado inicial: somente `MLB`.
- Piloto: exatamente 30 produtos sorteados entre os 235 itens do CSV recebido.
- Amostra aleatória estratificada por `Marca + Segmento`, reproduzível por `sampleSeed`.
- AvantPro e qualquer fornecedor pago ficam fora do escopo.
- Não calcular nem exibir previsão de unidades vendidas por mês.
- API oficial é fonte principal; página pública é fonte complementar e sempre datada.
- Falta de evidência produz `insufficient`/`inconclusive`, nunca demanda zero.
- `SourcingItem.score` fica `null` em estudos `catalog_opportunity`.
- Confiança baixa bloqueia recomendação automática.
- Cada inclusão, exclusão, correção e conclusão deve ser auditável.
- O piloto é visível e executável apenas por admin.
- `/oportunidades` é a rota canônica; `/sourcing` redireciona para ela.
- UI 100% pt-BR, usando tokens de `app/globals.css`, foco visível e contraste AA.
- Preservar alterações locais não relacionadas no worktree.

---

## File Structure

### Domínio e persistência

- `lib/opportunities/types.ts` — contratos compartilhados do piloto.
- `lib/opportunities/catalog.ts` — parser e normalização do CSV.
- `lib/opportunities/sampler.ts` — PRNG e amostragem estratificada.
- `lib/opportunities/profile.ts` — perfil de roupa e sugestões visuais.
- `lib/opportunities/query-planner.ts` — três a cinco buscas explicadas por item.
- `lib/opportunities/evidence-store.ts` — persistência idempotente de snapshots.
- `lib/opportunities/ml-official.ts` — coleta oficial injetável/testável.
- `lib/opportunities/comparables.ts` — deduplicação e filtros de comparabilidade.
- `lib/opportunities/decision.ts` — estatística descritiva e matriz determinística.
- `lib/opportunities/report.ts` — CSV final auditável.
- `prisma/schema.prisma` e migration — extensão de sourcing e novas tabelas.

### APIs

- `app/api/opportunities/studies/route.ts` — criar/listar estudos.
- `app/api/opportunities/studies/[id]/source-pdf/route.ts` — servir PDF autorizado.
- `app/api/opportunities/studies/[id]/run/route.ts` — avançar um item de forma retomável.
- `app/api/opportunities/items/[id]/photo/route.ts` — confirmar recorte.
- `app/api/opportunities/items/[id]/profile/route.ts` — sugerir/confirmar perfil.
- `app/api/opportunities/items/[id]/browser-session/route.ts` — iniciar Truth Capture.
- `app/api/opportunities/items/[id]/browser-capture/route.ts` — callback assinado.
- `app/api/opportunities/items/[id]/comparables/route.ts` — revisão humana.
- `app/api/opportunities/items/[id]/finalist/route.ts` — promover finalista para precificação.
- `app/api/opportunities/studies/[id]/report/route.ts` — exportar CSV.

### UI e extensão

- `app/oportunidades/page.tsx` — lista admin-only.
- `app/oportunidades/[id]/page.tsx` — detalhe do estudo.
- `app/sourcing/page.tsx` — redirect compatível.
- `components/opportunities/OpportunityWorkbench.tsx` — importação, amostra e progresso.
- `components/opportunities/OpportunityResultsTable.tsx` — decisões dos 30 itens.
- `components/opportunities/OpportunityItemDetail.tsx` — prova e revisão.
- `components/opportunities/PdfPhotoCropper.tsx` — página PDF, recorte e confirmação.
- `tools/ml-pricing-extension/{content.js,background.js,manifest.json,README.md}` — modo de captura de pesquisa.

### Testes

- `tests/opportunity-schema.test.ts`
- `tests/opportunity-catalog.test.ts`
- `tests/opportunity-sampler.test.ts`
- `tests/opportunity-profile.test.ts`
- `tests/opportunity-query-planner.test.ts`
- `tests/opportunity-study-route.test.ts`
- `tests/opportunity-photo-route.test.ts`
- `tests/opportunity-ml-official.test.ts`
- `tests/opportunity-run-route.test.ts`
- `tests/opportunity-browser-session.test.ts`
- `tests/opportunity-browser-capture.test.ts`
- `tests/opportunity-comparables.test.ts`
- `tests/opportunity-decision.test.ts`
- `tests/opportunity-finalist.test.ts`
- `tests/opportunity-report.test.ts`
- `tests/opportunity-ui.test.ts`
- `tests/ml-pricing-extension-content.test.ts` (modificar)

---

## Phase 1 — Entrada, amostra e perfil confirmado

### Task 1: Persistência auditável do estudo

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260731120000_opportunity_study/migration.sql`
- Create: `lib/opportunities/types.ts`
- Create: `tests/opportunity-schema.test.ts`

**Interfaces:**
- Produces: `OpportunityConclusion`, `EvidenceSource`, `ResearchStatus`, Prisma models `SourcingResearchQuery`, `SourcingComparable`, `SourcingEvidence`.
- Consumes: modelos existentes `SourcingBatch`, `SourcingItem`, `User`, `ProductReview`.

- [ ] **Step 1: Write the failing schema contract test**

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const schema = readFileSync("prisma/schema.prisma", "utf8");

describe("opportunity study schema", () => {
  it("persiste amostra, evidencias, comparaveis e conclusao sem score", () => {
    expect(schema).toContain("model SourcingResearchQuery");
    expect(schema).toContain("model SourcingComparable");
    expect(schema).toContain("model SourcingEvidence");
    expect(schema).toContain("sampleSeed");
    expect(schema).toContain("sampleManifest");
    expect(schema).toContain("finalistProductReviewId");
    expect(schema).toContain("conclusionReasons");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/opportunity-schema.test.ts`

Expected: FAIL because the new models and fields do not exist.

- [ ] **Step 3: Add exact domain types and Prisma fields**

```ts
// lib/opportunities/types.ts
export type EvidenceSource = "catalog" | "photo_observation" | "ml_official" | "public_page";
export type EvidenceLevel = "strong" | "moderate" | "insufficient";
export type CompetitionLevel = "low" | "medium" | "high" | "unavailable";
export type EvidenceConfidence = "high" | "medium" | "low";
export type OpportunityConclusion =
  | "investigate_first"
  | "small_batch_test"
  | "request_information"
  | "do_not_prioritize"
  | "inconclusive";
export type ResearchStatus = "pending" | "running" | "review" | "completed" | "error";
```

In Prisma, add these exact nullable/additive fields to `SourcingBatch`:

```prisma
marketplace         String   @default("mercado_livre")
studyType           String   @default("legacy")
sampleSeed          String?
sampleStrategy      String?
sampleManifest      String?
sourceFileName      String?
sourceHash          String?
sourcePdfUrl        String?
snapshotStartedAt   DateTime?
snapshotCompletedAt DateTime?
researchQueries     SourcingResearchQuery[]
evidences           SourcingEvidence[]
```

Add these exact nullable/additive fields and relations to `SourcingItem`:

```prisma
sourceCode             String?
brand                  String?
segment                String?
garmentType            String?
fabricLine             String?
sizesJson              String?
colorsJson             String?
sourcePhotoRef         String?
sourcePage             Int?
photoStatus            String?
photoUrl               String?
profileJson            String?
categoryId             String?
categoryStatus         String?
demandLevel            String?
competitionLevel       String?
priceEvidenceJson      String?
evidenceConfidence     String?
conclusion             String?
conclusionReasons      String?
researchStatus         String?
researchError          String?
finalistProductReviewId String?
researchQueries        SourcingResearchQuery[]
comparables            SourcingComparable[]
evidences              SourcingEvidence[]
```

`finalistProductReviewId` is an audit reference stored as a scalar in this pilot, without
a foreign key, so deleting or moving the downstream pricing record cannot destroy the
study history. Add the new models, relations and indexes:

```prisma
model SourcingResearchQuery {
  id          String   @id @default(cuid())
  itemId      String
  queryText   String
  purpose     String
  categoryId  String?
  status      String   @default("pending")
  attempt     Int      @default(0)
  error       String?
  startedAt   DateTime?
  completedAt DateTime?
  createdAt   DateTime @default(now())
  item        SourcingItem @relation(fields: [itemId], references: [id], onDelete: Cascade)
  comparables SourcingComparable[]
  evidences   SourcingEvidence[]
  @@unique([itemId, queryText])
  @@index([itemId, status])
}

model SourcingComparable {
  id                   String   @id @default(cuid())
  itemId               String
  queryId              String?
  mlItemId             String?
  mlProductId          String?
  permalink            String
  title                String
  price                Float?
  sellerId             String?
  position             Int?
  sponsored            Boolean?
  catalogListing       Boolean?
  fullShipping         Boolean?
  freeShipping         Boolean?
  included             Boolean?
  inclusionReasons     String?
  exclusionReasons     String?
  comparisonConfidence String?
  reviewedByEmail      String?
  reviewedAt           DateTime?
  rawData              String?
  capturedAt           DateTime
  item                  SourcingItem @relation(fields: [itemId], references: [id], onDelete: Cascade)
  query                 SourcingResearchQuery? @relation(fields: [queryId], references: [id], onDelete: SetNull)
  @@unique([itemId, permalink])
  @@index([itemId, included])
}

model SourcingEvidence {
  id           String   @id @default(cuid())
  batchId      String
  itemId       String?
  queryId      String?
  source       String
  evidenceKey  String
  url          String?
  rawPayload   String?
  visualUrl    String?
  contentHash  String
  capturedAt   DateTime
  staleAt      DateTime?
  batch        SourcingBatch @relation(fields: [batchId], references: [id], onDelete: Cascade)
  item         SourcingItem? @relation(fields: [itemId], references: [id], onDelete: Cascade)
  query        SourcingResearchQuery? @relation(fields: [queryId], references: [id], onDelete: SetNull)
  @@unique([batchId, evidenceKey, contentHash])
  @@index([itemId, source, capturedAt])
}
```

Create the additive SQL migration at
`prisma/migrations/20260731120000_opportunity_study/migration.sql`; it must only add columns,
tables, foreign keys and indexes, without dropping or rewriting legacy sourcing data.

- [ ] **Step 4: Validate schema and run the test**

Run: `npx prisma validate && npx prisma generate && npx vitest run tests/opportunity-schema.test.ts`

Expected: all commands succeed.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260731120000_opportunity_study lib/opportunities/types.ts tests/opportunity-schema.test.ts
git commit -m "feat(opportunities): add auditable study schema"
```

### Task 2: CSV parser and deterministic stratified sample

**Files:**
- Create: `lib/opportunities/catalog.ts`
- Create: `lib/opportunities/sampler.ts`
- Create: `tests/fixtures/opportunities/catalog.csv`
- Create: `tests/opportunity-catalog.test.ts`
- Create: `tests/opportunity-sampler.test.ts`

**Interfaces:**
- Produces: `parseOpportunityCatalogCsv(text): CatalogProduct[]`.
- Produces: `selectStratifiedSample(products, count, seed): SampleSelection[]`.
- Consumes: no database or network.

- [ ] **Step 1: Write failing parser and sampler tests**

```ts
const rows = parseOpportunityCatalogCsv(fixture);
expect(rows[0]).toMatchObject({
  code: "6385", garmentType: "LEGGING COM BOLSO", segment: "Plus Size",
  sizes: ["P PLUS", "GG PLUS"], sourcePage: 18
});
expect(rows).toHaveLength(8);

const a = selectStratifiedSample(rows, 6, "pilot-seed-1");
const b = selectStratifiedSample(rows, 6, "pilot-seed-1");
expect(a).toEqual(b);
expect(new Set(a.map((x) => x.brand)).size).toBeGreaterThan(1);
expect(a.every((x) => x.sampleReason.length > 0)).toBe(true);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts`

Expected: FAIL because both modules are missing.

- [ ] **Step 3: Implement a quote-aware parser and seeded PRNG**

```ts
export type CatalogProduct = {
  code: string; name: string; brand: string; segment: string;
  garmentType: string; fabricLine: string; sizes: string[]; colors: string[];
  sourcePhotoRef: string; sourcePage: number; notes: string;
};

export function parseOpportunityCatalogCsv(text: string): CatalogProduct[];
export type SampleSelection = CatalogProduct & { stratum: string; sampleReason: string; sampleOrder: number };
export function selectStratifiedSample(
  products: CatalogProduct[], count: number, seed: string
): SampleSelection[];
```

Use FNV-1a to seed a Mulberry32 PRNG. Allocate proportionally by `brand + segment`, guarantee
one slot for every brand and every segment with at least five rows, then prefer different
`garmentType` values inside a stratum. Throw when `count > products.length`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/catalog.ts lib/opportunities/sampler.ts tests/fixtures/opportunities tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts
git commit -m "feat(opportunities): parse catalog and sample products"
```

### Task 3: Admin study creation API

**Files:**
- Create: `lib/opportunities/create-study.ts`
- Create: `app/api/opportunities/studies/route.ts`
- Create: `tests/opportunity-study-route.test.ts`

**Interfaces:**
- Consumes: `parseOpportunityCatalogCsv`, `selectStratifiedSample`, `getCurrentProject`, `isAdmin`.
- Produces: `createOpportunityStudy(input): Promise<{ batchId: string; selectedCodes: string[] }>`.

- [ ] **Step 1: Write route tests for auth, exact count, seed and idempotent manifest**

```ts
it("recusa operador", async () => {
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador" } as never);
  expect((await POST(requestWithCatalog())).status).toBe(403);
});

it("cria 30 itens sem score e salva hash/seed", async () => {
  const response = await POST(requestWithCatalog({ targetCount: 30, seed: "seed-1" }));
  expect(response.status).toBe(201);
  expect(prisma.sourcingBatch.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ studyType: "catalog_opportunity", targetCount: 30, sampleSeed: "seed-1" })
  }));
});
```

- [ ] **Step 2: Run the route test to verify failure**

Run: `npx vitest run tests/opportunity-study-route.test.ts`

Expected: FAIL because the route does not exist.

- [ ] **Step 3: Implement multipart upload and transactional creation**

Accept `csv`, `pdf`, optional `name`, optional `seed`, and require `targetCount === 30` for
`catalog_opportunity`. Compute SHA-256 over CSV bytes, upload source PDF to
`opportunities/{projectId}/{batchId}/source.pdf`, then create the batch and 30 items in a
transaction. Store the ordered selection manifest as JSON in
`SourcingBatch.sampleManifest`; each entry contains `sourceCode`, `sampleOrder`, `stratum`
and `sampleReason`.

```ts
export async function createOpportunityStudy(input: {
  projectId: string; userId: string; name: string; csvText: string;
  sourceFileName: string; sourceHash: string; seed: string; targetCount: 30;
}): Promise<{ batchId: string; selectedCodes: string[] }>;
```

Extend `uploadImage` with a generic `uploadObject(path, bytes, contentType)` rather than
duplicating Supabase credentials; keep `uploadImage` as a wrapper.

- [ ] **Step 4: Run focused and regression tests**

Run: `npx vitest run tests/opportunity-study-route.test.ts && npx tsc --noEmit`

Expected: opportunity tests pass; legacy sourcing types still compile.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/create-study.ts lib/supabase-storage.ts app/api/opportunities/studies tests/opportunity-study-route.test.ts
git commit -m "feat(opportunities): create pilot studies from catalog"
```

### Task 4: PDF photo confirmation

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `app/api/opportunities/studies/[id]/source-pdf/route.ts`
- Create: `app/api/opportunities/items/[id]/photo/route.ts`
- Create: `components/opportunities/PdfPhotoCropper.tsx`
- Create: `tests/opportunity-photo-route.test.ts`

**Interfaces:**
- Consumes: source PDF object, `SourcingItem.sourcePage`, `uploadObject`.
- Produces: confirmed `photoUrl`, `photoStatus="confirmed"`, immutable catalog evidence.

- [ ] **Step 1: Add failing authorization and confirmation tests**

```ts
it("nao confirma foto de item fora do projeto", async () => {
  expect((await POST(photoRequest(), { params: Promise.resolve({ id: "other" }) })).status).toBe(404);
});

it("salva recorte e evidencia somente com confirm=true", async () => {
  const response = await POST(photoRequest({ confirm: "true", image: pngFile }), ctx("i1"));
  expect(response.status).toBe(200);
  expect(prisma.sourcingItem.update).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ photoStatus: "confirmed" })
  }));
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-photo-route.test.ts`

Expected: FAIL because routes do not exist.

- [ ] **Step 3: Install PDF.js and implement protected source/crop upload**

Run: `npm install pdfjs-dist`

`source-pdf` must verify admin access to the study and stream the stored PDF with
`content-type: application/pdf`. `PdfPhotoCropper` dynamically imports `pdfjs-dist`, renders
only `sourcePage` into canvas, supports pointer drag, and posts the cropped PNG plus
`x,y,width,height,page` metadata. The route rejects non-image, empty, or >12 MB payloads.

```ts
type ConfirmedCrop = { page: number; x: number; y: number; width: number; height: number };
// storage path: opportunities/{projectId}/{batchId}/items/{itemId}.png
```

- [ ] **Step 4: Verify focused behavior and production build compatibility**

Run: `npx vitest run tests/opportunity-photo-route.test.ts && npx tsc --noEmit && npm run build`

Expected: PASS; PDF.js is client-only and does not execute during SSR.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json app/api/opportunities components/opportunities/PdfPhotoCropper.tsx tests/opportunity-photo-route.test.ts
git commit -m "feat(opportunities): confirm catalog photos from PDF"
```

### Task 5: Apparel profile and query planner

**Files:**
- Create: `lib/opportunities/profile.ts`
- Create: `lib/opportunities/query-planner.ts`
- Create: `app/api/opportunities/items/[id]/profile/route.ts`
- Create: `tests/opportunity-profile.test.ts`
- Create: `tests/opportunity-query-planner.test.ts`

**Interfaces:**
- Produces: `buildCatalogProfile(item): ApparelOpportunityProfile`.
- Produces: `suggestPhotoFeatures(profile, photoUrl): Promise<ProfileFeature[]>`.
- Produces: `planResearchQueries(profile): PlannedQuery[]` with 3–5 unique queries.

- [ ] **Step 1: Write tests that enforce source precedence and safe visual claims**

```ts
expect(mergeProfile(catalogProfile, [{ value: "algodao", source: "photo_observation", confidence: "low" }]).fabricLine)
  .toBe("DRY FIT");
expect(planResearchQueries(leggingProfile).map((q) => q.text)).toEqual([
  "legging feminina plus size",
  "legging academia plus size bolso",
  "calça legging suplex feminina bolso",
  "legging zero transparência plus size"
]);
expect(allowedPhotoFeature("proteção UV 50+")).toBe(false);
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts`

Expected: FAIL because modules are missing.

- [ ] **Step 3: Implement deterministic base profile and optional JSON vision suggestion**

Use catalog fields as immutable facts. Adapt the multimodal request pattern in
`observeProductPhotos`, but demand JSON shaped as:

```ts
type ProfileFeature = {
  key: "modeling" | "length" | "neckline" | "waist" | "pocket" | "visible_detail";
  value: string;
  source: "photo_observation";
  confidence: "high" | "medium" | "low";
};
```

Reject unknown keys, technology/material claims, and invalid JSON. The route offers
`action="suggest"` and `action="confirm"`; only confirmed profile JSON creates research
query rows.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/profile.ts lib/opportunities/query-planner.ts app/api/opportunities/items tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts
git commit -m "feat(opportunities): build apparel research profiles"
```

---

## Phase 2 — Pesquisa, comparáveis e decisão

### Task 6: Official Mercado Livre evidence collector

**Files:**
- Create: `lib/opportunities/ml-official.ts`
- Create: `lib/opportunities/evidence-store.ts`
- Create: `tests/opportunity-ml-official.test.ts`

**Interfaces:**
- Consumes: `PlannedQuery`, injected `meliFetch`.
- Produces: `collectOfficialEvidence(input): Promise<OfficialResearchResult>`.
- Produces: `persistEvidenceSnapshot(tx, evidence): Promise<string>`.

- [ ] **Step 1: Write fixtures/tests for category, highlights, trends and unavailable fields**

```ts
const result = await collectOfficialEvidence({ profile, queries, fetchMl: fakeMl });
expect(result.category).toEqual({ id: "MLB123", name: "Leggings Femininas" });
expect(result.highlights[0]).toMatchObject({ position: 6, type: "PRODUCT" });
expect(result.trends[0]).toMatchObject({ keyword: "legging academia plus size", group: "growing" });
expect(result).not.toHaveProperty("monthlySales");
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-ml-official.test.ts`

Expected: FAIL because collector is missing.

- [ ] **Step 3: Implement explicit endpoint adapters**

Call category discovery/predictor, leaf category detail, highlights, trends and resolvable
PRODUCT/USER_PRODUCT details. Preserve ITEM entries even when detail is unavailable. Map
trend indices 0–9 to `growing`, 10–29 to `desired`, and 30–49 to `popular`. Set trend
`staleAt = capturedAt + 7 days`; other study snapshots expire at the next run.

Never read `sold_quantity` into the opportunity contract.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/opportunity-ml-official.test.ts tests/ranking-opportunity-route.test.ts && npx tsc --noEmit`

Expected: PASS, including the existing no-inference pricing assertion.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/ml-official.ts lib/opportunities/evidence-store.ts tests/opportunity-ml-official.test.ts
git commit -m "feat(opportunities): collect official ML evidence"
```

### Task 7: Resumable study runner

**Files:**
- Create: `lib/opportunities/run-item.ts`
- Create: `app/api/opportunities/studies/[id]/run/route.ts`
- Create: `tests/opportunity-run-route.test.ts`

**Interfaces:**
- Consumes: confirmed photo/profile/query rows and official collector.
- Produces: one state transition per POST, safe to retry.

- [ ] **Step 1: Write failing state-machine tests**

```ts
it("nao pesquisa antes de foto e perfil confirmados", async () => {
  expect((await POST(runRequest("i1"), ctx("b1"))).status).toBe(409);
});
it("retry nao duplica evidencia concluida", async () => {
  await POST(runRequest("i1"), ctx("b1"));
  await POST(runRequest("i1"), ctx("b1"));
  expect(prisma.sourcingEvidence.create).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-run-route.test.ts`

Expected: FAIL because runner is missing.

- [ ] **Step 3: Implement item-level locking and retry/backoff boundaries**

POST body is `{ itemId }`. Validate admin/project/batch. Transition
`pending -> running -> review`, increment query attempt, and store failure text without
deleting completed evidence. Return HTTP 429 with retry information when ML rate limiting
persists; return partial official results when public capture is pending.

- [ ] **Step 4: Run focused tests and legacy batch tests**

Run: `npx vitest run tests/opportunity-run-route.test.ts tests/opportunity-study-route.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/run-item.ts app/api/opportunities/studies tests/opportunity-run-route.test.ts
git commit -m "feat(opportunities): run studies with resumable evidence"
```

### Task 8: Truth Capture opportunity mode

**Files:**
- Modify: `lib/auth-token.ts`
- Modify: `middleware.ts`
- Create: `app/api/opportunities/items/[id]/browser-session/route.ts`
- Create: `app/api/opportunities/items/[id]/browser-capture/route.ts`
- Modify: `tools/ml-pricing-extension/content.js`
- Modify: `tools/ml-pricing-extension/background.js`
- Modify: `tools/ml-pricing-extension/manifest.json`
- Modify: `tools/ml-pricing-extension/README.md`
- Create: `tests/opportunity-browser-session.test.ts`
- Create: `tests/opportunity-browser-capture.test.ts`
- Modify: `tests/ml-pricing-extension-content.test.ts`

**Interfaces:**
- Produces token scope `extension_opportunity_research` with `itemId`, `batchId`, `flowId`.
- Produces message `truth-opportunity-submit`.
- Consumes planned query rows and callback URL.

- [ ] **Step 1: Write failing token/session/capture and static extension tests**

```ts
expect(contentSource).toContain("tmOpportunityInit");
expect(contentSource).toContain("truth-opportunity-submit");
expect(backgroundSource).toContain("message.type === \"truth-opportunity-submit\"");
expect(manifest.version).toBe("2.2.0");
```

Route tests must reject expired token, wrong `itemId`, wrong project, non-ML URL and
payload without `capturedAt`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/opportunity-browser-session.test.ts tests/opportunity-browser-capture.test.ts tests/ml-pricing-extension-content.test.ts`

Expected: FAIL on missing scope/mode.

- [ ] **Step 3: Implement signed session and extension collection**

Session response:

```ts
type OpportunityBrowserSession = {
  flowId: string;
  searchUrl: string; // first query + #tmOpportunityInit=<encoded state>
  callbackUrl: string;
  queryCount: number;
};
```

The extension collects visible result cards with `{ id, permalink, title, price,
position, sponsored, catalogListing, fullShipping, freeShipping, sellerId, rawText }`,
submits one query at a time, persists index in `chrome.storage.local`, and opens the next
query only after callback success. It must label observed position; it must not emit
`sales`, `demand` or inferred seller data.

- [ ] **Step 4: Run extension/API regression tests**

Run: `npx vitest run tests/opportunity-browser-session.test.ts tests/opportunity-browser-capture.test.ts tests/ml-pricing-extension-content.test.ts tests/ml-competitor-session-route.test.ts && npx tsc --noEmit`

Expected: all new and existing extension modes pass.

- [ ] **Step 5: Commit**

```bash
git add lib/auth-token.ts middleware.ts app/api/opportunities/items tools/ml-pricing-extension tests/opportunity-browser-session.test.ts tests/opportunity-browser-capture.test.ts tests/ml-pricing-extension-content.test.ts
git commit -m "feat(opportunities): capture public ML research pages"
```

### Task 9: Comparable curation and review API

**Files:**
- Create: `lib/opportunities/comparables.ts`
- Create: `app/api/opportunities/items/[id]/comparables/route.ts`
- Create: `tests/opportunity-comparables.test.ts`

**Interfaces:**
- Produces: `classifyComparable(profile, card): ComparableAssessment`.
- Produces: PATCH body `{ comparableId, included, reason }`.
- Consumes: official/public candidates and confirmed profile.

- [ ] **Step 1: Write failing table-driven filter tests**

```ts
it.each([
  ["kit 3 leggings plus size", false, "kit_or_wholesale"],
  ["legging infantil com bolso", false, "wrong_audience"],
  ["legging feminina plus size com bolso", true, "matching_garment"],
  ["bermuda feminina suplex", false, "wrong_garment_type"]
])("classifica %s", (title, included, reason) => {
  expect(classifyComparable(profile, card(title))).toMatchObject({ included, primaryReason: reason });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-comparables.test.ts`

Expected: FAIL because comparator is missing.

- [ ] **Step 3: Implement normalized tokens, hard exclusions and manual override**

Hard rules cover garment, audience, child/adult, plus size, kit/wholesale, new/used and
central differentiators. Ambiguous fabric/modeling yields `included=null` and
`comparisonConfidence="low"`. Manual PATCH records previous decision as
`SourcingEvidence(source="catalog", evidenceKey="comparable-review:<id>")` and updates
reviewer email/time/reason.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/opportunity-comparables.test.ts tests/opportunity-browser-capture.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/comparables.ts app/api/opportunities/items tests/opportunity-comparables.test.ts
git commit -m "feat(opportunities): curate comparable apparel listings"
```

### Task 10: Deterministic evidence decision engine

**Files:**
- Create: `lib/opportunities/decision.ts`
- Create: `tests/opportunity-decision.test.ts`

**Interfaces:**
- Produces: `evaluateOpportunity(input): OpportunityDecision`.
- Consumes: approved comparables, official highlights/trends, profile/category status.

- [ ] **Step 1: Write failing tests for statistics, pressure alerts, confidence and matrix**

```ts
expect(priceSummary([79, 89, 99, 109, 499])).toMatchObject({ median: 99, q1: 89, q3: 109 });
expect(evaluateCompetition({ top3SellerShare: .65, sponsoredShare: .45, availableIndicators: 5 }).level).toBe("high");
expect(evaluateConfidence({ validComparables: 7, categoryConfirmed: true, photoConfirmed: true, queriesAgree: true })).toBe("low");
expect(evaluateOpportunity(strongDemandMediumCompetition)).toMatchObject({ conclusion: "investigate_first" });
expect(evaluateOpportunity({ ...strongDemandMediumCompetition, confidence: "low" })).toMatchObject({ conclusion: "inconclusive" });
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/opportunity-decision.test.ts`

Expected: FAIL because engine is missing.

- [ ] **Step 3: Implement `pilot-v1` policy exactly**

Use linear interpolation quartiles and retain outliers with `isOutlier`. Implement the
five competition alerts and thresholds from the spec. Demand is `strong`, `moderate` or
`insufficient`; absence from top/trends never becomes zero. Persist policy version,
inputs and reasons in `conclusionReasons`; set legacy `score=null`.

```ts
export type OpportunityDecision = {
  demandLevel: EvidenceLevel;
  competitionLevel: CompetitionLevel;
  confidence: EvidenceConfidence;
  conclusion: OpportunityConclusion;
  reasons: string[];
  price: { min: number|null; median: number|null; q1: number|null; q3: number|null; max: number|null };
  policyVersion: "pilot-v1";
};
```

- [ ] **Step 4: Run all domain tests**

Run: `npx vitest run tests/opportunity-*.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/decision.ts tests/opportunity-decision.test.ts
git commit -m "feat(opportunities): classify evidence with pilot policy"
```

---

## Phase 3 — Operação, finalistas e entrega

### Task 11: Opportunities list and detail UI

**Files:**
- Modify: `components/AppShell.tsx`
- Create: `app/oportunidades/page.tsx`
- Create: `app/oportunidades/[id]/page.tsx`
- Modify: `app/sourcing/page.tsx`
- Create: `components/opportunities/OpportunityWorkbench.tsx`
- Create: `components/opportunities/OpportunityResultsTable.tsx`
- Create: `components/opportunities/OpportunityItemDetail.tsx`
- Create: `tests/opportunity-ui.test.ts`

**Interfaces:**
- Consumes: study/item Prisma views, photo/profile/run/capture/review APIs.
- Produces: admin workflow from upload to evidence detail.

- [ ] **Step 1: Write failing static UI contract tests**

```ts
expect(shell).toContain('href: "/oportunidades"');
expect(page).toContain("Investigar primeiro");
expect(page).toContain("Testar lote pequeno");
expect(page).toContain("Análise inconclusiva");
expect(page).not.toContain("score de atratividade");
expect(sourcingPage).toContain('redirect("/oportunidades")');
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-ui.test.ts`

Expected: FAIL because route/components do not exist.

- [ ] **Step 3: Implement admin list and detail matching the approved mockup**

Server pages enforce `isAdmin`; non-admin receives `notFound()`. Workbench uploads CSV/PDF,
shows sample manifest and 30-photo confirmation progress. Results table filters by five
conclusions. Detail shows facts vs observations, raw source/date, included/excluded cards,
and buttons `Abrir captura`, `Revisar comparáveis`, `Dados brutos`.

Use semantic buttons, `.focus-ring`, existing `Panel`/`Chip`, and no hard-coded colors.

- [ ] **Step 4: Run UI, accessibility-adjacent and build checks**

Run: `npx vitest run tests/opportunity-ui.test.ts tests/theme.test.ts tests/hud.test.ts && npx tsc --noEmit && npm run build`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/AppShell.tsx app/oportunidades app/sourcing/page.tsx components/opportunities tests/opportunity-ui.test.ts
git commit -m "feat(opportunities): add auditable pilot workspace"
```

### Task 12: Finalist promotion and official financial handoff

**Files:**
- Create: `app/api/opportunities/items/[id]/finalist/route.ts`
- Modify: `components/opportunities/OpportunityItemDetail.tsx`
- Create: `tests/opportunity-finalist.test.ts`

**Interfaces:**
- Consumes: item conclusion/profile, `{ cost, minimumPrice?, initialStock, weight?, dimensions? }`.
- Produces: linked `ProductReview` and `finalistProductReviewId`, then directs to existing ML pricing flow.

- [ ] **Step 1: Write failing validation/idempotency tests**

```ts
it("exige custo e estoque inicial positivos", async () => {
  expect((await POST(finalistRequest({ cost: 0, initialStock: 0 }), ctx("i1"))).status).toBe(400);
});
it("repetir promocao atualiza o mesmo ProductReview", async () => {
  await POST(finalistRequest(validInput), ctx("i1"));
  await POST(finalistRequest(validInput), ctx("i1"));
  expect(prisma.productReview.create).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-finalist.test.ts`

Expected: FAIL because endpoint is missing.

- [ ] **Step 3: Implement explicit promotion instead of a second pricing engine**

Create/update one `ProductReview` with deterministic `rowId=opportunity-{itemId}`,
`relationType="simple"`, profile fields, `cost`, `stock` and raw packaging data. Link it
through `finalistProductReviewId`. Return:

```ts
{ ok: true, productReviewId: string, pricingUrl: `/precificacao?project=${projectId}&product=${productReviewId}` }
```

Do not duplicate fee/shipping formulas. The operator uses the existing official pricing
generation after promotion.

- [ ] **Step 4: Run pricing regressions**

Run: `npx vitest run tests/opportunity-finalist.test.ts tests/generate-ml-prices-route-engine-integration.test.ts tests/ml-official-pricing-quote.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/api/opportunities/items components/opportunities/OpportunityItemDetail.tsx tests/opportunity-finalist.test.ts
git commit -m "feat(opportunities): hand finalists to official pricing"
```

### Task 13: Audit report export

**Files:**
- Create: `lib/opportunities/report.ts`
- Create: `app/api/opportunities/studies/[id]/report/route.ts`
- Modify: `components/opportunities/OpportunityResultsTable.tsx`
- Create: `tests/opportunity-report.test.ts`

**Interfaces:**
- Produces: UTF-8 BOM CSV, one row per sampled product.
- Consumes: completed study, evidence counts, decision reasons and finalist link.

- [ ] **Step 1: Write failing report test**

```ts
const csv = buildOpportunityReport(studyFixture);
expect(csv.startsWith("\uFEFF")).toBe(true);
expect(csv).toContain("Código,Produto,Demanda,Concorrência,Confiança,Decisão");
expect(csv).toContain("6385,Legging com bolso,Forte,Média,Alta,Investigar primeiro");
expect(csv).toContain("Fontes oficiais");
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/opportunity-report.test.ts`

Expected: FAIL because report module is missing.

- [ ] **Step 3: Implement stable CSV columns and authorized download**

Columns: code, product, brand, segment, garment, demand, competition, price min/q1/median/q3/max,
confidence, conclusion, reasons, official evidence count, public capture count, excluded count,
captured-at range, finalist product ID. Escape quotes/newlines and return
`content-disposition: attachment; filename="oportunidades-<slug>-<date>.csv"`.

- [ ] **Step 4: Run report and route tests**

Run: `npx vitest run tests/opportunity-report.test.ts tests/opportunity-ui.test.ts && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/report.ts app/api/opportunities/studies components/opportunities/OpportunityResultsTable.tsx tests/opportunity-report.test.ts
git commit -m "feat(opportunities): export auditable pilot report"
```

### Task 14: Full pilot verification and operational documentation

**Files:**
- Modify: `README.md`
- Modify: `HANDOFF.md`
- Modify: `tools/ml-pricing-extension/README.md`
- Create: `docs/oportunidades-piloto-operacao.md`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: reproducible admin runbook and verification evidence.

- [ ] **Step 1: Add the runbook before the live run**

Document exact sequence: connect ML technical account, select project, upload CSV and
`CATÁLOGO VERÃO 2027 (3).pdf`, record seed, verify 30-code manifest, confirm photos,
confirm profiles/categories, run official collection, load extension v2.2.0, capture
public queries, review every ambiguous comparable, complete decisions, promote selected
finalists, export report.

- [ ] **Step 2: Run the complete automated suite**

Run: `npm test`

Expected: all Vitest suites pass with no unhandled rejection.

- [ ] **Step 3: Run static and production verification**

Run: `npx prisma validate && npx prisma generate && npx tsc --noEmit && npm run build`

Expected: every command exits 0.

- [ ] **Step 4: Execute the 30-item acceptance checklist**

Record in `docs/oportunidades-piloto-operacao.md`:

```markdown
- [ ] 30/30 codes match the saved manifest
- [ ] 30/30 photos manually confirmed
- [ ] 0 confident recommendation with wrong category
- [ ] >=85% auto-included comparables accepted by human review
- [ ] Every conclusion has source and capturedAt
- [ ] Every exclusion has a reason
- [ ] Re-running the same snapshot preserves conclusions
- [ ] Partial failure appears as pending/inconclusive, never score zero
```

Do not fabricate completion. Leave unchecked items unchecked and attach the observed
counts/errors after the live run.

- [ ] **Step 5: Commit documentation and verification results**

```bash
git add README.md HANDOFF.md tools/ml-pricing-extension/README.md docs/oportunidades-piloto-operacao.md
git commit -m "docs(opportunities): add pilot runbook and verification"
```

---

## Final Review Gate

Before merging or deploying:

1. Invoke `superpowers:verification-before-completion` and rerun the commands from Task 14.
2. Invoke `superpowers:requesting-code-review` against the design and this plan.
3. Confirm the migration is additive and EasyPanel points to the current Supabase project.
4. Confirm extension `2.2.0` is downloadable from `/api/extension/download` and the operator reloads it.
5. Do not claim market winners until the 30-item human review is recorded.
