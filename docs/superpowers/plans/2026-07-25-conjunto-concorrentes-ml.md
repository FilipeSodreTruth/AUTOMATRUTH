# Conjunto Curado de Concorrentes ML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que o operador selecione e mantenha varios anuncios equivalentes do Mercado Livre por produto-pai, para que cada rodada de precificacao calcule a media somente a partir desses anuncios curados e atualizados.

**Architecture:** Um conjunto persistente (`ProductMlCompetitorSet`) pertence ao produto-pai; suas selecoes (`ProductMlCompetitorSelection`) sao anuncios ML escolhidos manualmente. A extensao recebe uma sessao curta e vinculada ao projeto/produto, grava selecoes por um callback dedicado e depois atualiza seus precos. A rodada cria `PricingCompetitor` como snapshot imutavel das selecoes ativas, sem busca heuristica para produtos de projeto que ainda nao possuem conjunto ativo.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Prisma/PostgreSQL, Vitest, extensao Chrome Manifest V3, Mercado Livre API.

## Global Constraints

- Selecao humana e a unica autoridade para incluir ou remover concorrentes; IA apenas auxilia com busca e alertas.
- O conjunto pertence ao produto-pai. Produtos com `relationType === "variation"` resolvem o pai pelo mesmo `projectId` e `parentSku`.
- A formula de preco sugerido permanece custo + taxas + frete + margem; a media de concorrentes e somente comparacao de mercado.
- Produtos sem conjunto ativo nao usam fallback por titulo/GTIN para compor media no fluxo de projeto; retornam `Sem concorrentes atualizados`.
- Cada rodada conserva snapshots mesmo quando o conjunto e alterado depois.
- Tokens da extensao para este fluxo expiram em 10 minutos e carregam `sub`, `projectId`, `productReviewId` do pai e `flowId` aleatorio.
- Nenhum endpoint novo aceita `productReviewId` ou `projectId` do corpo como autoridade; ambos sao conferidos no token e no banco.
- Sem novas dependencias npm.

---

## File Structure

- `prisma/schema.prisma` - tabelas persistentes, relacoes e referencias opcionais dos snapshots.
- `prisma/migrations/20260725120000_add_product_ml_competitor_sets/migration.sql` - migration aditiva correspondente.
- `lib/pricing-competitor-set.ts` - resolver de produto-pai, assinatura de identidade, leitura/escrita de conjunto e tipos compartilhados.
- `lib/auth-token.ts`, `middleware.ts` - token de sessao limitado a um fluxo de concorrentes.
- `app/api/products/[id]/ml-competitors/session/route.ts` - inicia busca no navegador com sessao escopada.
- `app/api/products/[id]/ml-competitors/browser-select/route.ts` - recebe selecoes da extensao e faz upsert seguro.
- `app/api/products/[id]/ml-competitors/route.ts` - lista conjunto, desativa selecao e inicia atualizacao de preco.
- `app/api/products/[id]/ml-competitors/browser-refresh/route.ts` - recebe preco recapturado pela extensao.
- `components/PricingCompetitorSetPanel.tsx` - mostra conjunto, abre extensao, remove/restaura itens e dispara refresh.
- `components/PricingCompetitorSetQueue.tsx` - fila da pagina de Precificacao para produtos-pai sem conjunto ou desatualizados.
- `app/precificacao/page.tsx` - carrega a fila do projeto atual e renderiza o painel de conjunto.
- `tools/ml-pricing-extension/content.js`, `background.js`, `manifest.json`, `README.md` - modo isolado de selecao e refresh de concorrentes.
- `lib/pricing-engine.ts` - aceita concorrentes curados como fonte explicita e nao monta concorrentes heurísticos quando a chamada de projeto suprime fallback.
- `app/api/projects/[id]/generate-ml-prices/route.ts` - carrega conjunto do produto-pai, cria snapshots e espelha somente valores revisados/atualizados.
- `app/api/pricing/competitors/review/route.ts` - sincroniza os agregados aprovados para `ProductReview` quando o resultado tiver `productReviewId`.
- `app/api/pricing/competitors/browser-search/route.ts` - remove a escrita de `categoryId`, inexistente em `PricingCompetitor`.

## Task 1: Persistencia e regras de produto-pai

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260725120000_add_product_ml_competitor_sets/migration.sql`
- Create: `lib/pricing-competitor-set.ts`
- Create: `tests/pricing-competitor-set.test.ts`

**Interfaces:**
- Produces:

```ts
export type ProductIdentity = Pick<ProductReview, "id" | "projectId" | "sku" | "gtin" | "brand" | "originalName" | "parentSku" | "relationType">;
export type BrowserCompetitorSelection = { mlItemId: string; sellerId?: string; catalogProductId?: string; title?: string; permalink: string; imageUrl?: string; price?: number; attributes?: string; rawData?: string };
```

- Produces `resolvePricingRoot(product: ProductIdentity): Promise<ProductIdentity>`.
- Produces `fingerprintPricingIdentity(product: ProductIdentity): string`.
- Produces `getActiveCompetitorSelections(productId: string): Promise<CuratedCompetitorSelection[]>`.
- Produces `upsertCuratedCompetitorSelections(input: UpsertCompetitorSelectionsInput): Promise<CuratedCompetitorSelection[]>`.

- [ ] **Step 1: Write the failing unit tests for parent resolution, fingerprinting, upsert and inactive selections**

```ts
it("variacao resolve o conjunto do pai no mesmo projeto", async () => {
  productFindFirst.mockResolvedValue({ id: "parent", projectId: "p1", sku: "PAI" });
  await expect(resolvePricingRoot({ id: "child", projectId: "p1", sku: "AZUL", parentSku: "PAI", relationType: "variation" } as any))
    .resolves.toMatchObject({ id: "parent" });
});

it("reenvio do mesmo MLB atualiza a selecao sem duplicar", async () => {
  selectionUpsert.mockResolvedValue({ id: "s1", mlItemId: "MLB10", lastCapturedPrice: 159.9 });
  await upsertCuratedCompetitorSelections({ rootProductId: "parent", actor: { id: "u1", email: "a@b" }, selections: [{ mlItemId: "MLB10", permalink: "https://ml/item", title: "Produto", price: 159.9 }] });
  expect(selectionUpsert).toHaveBeenCalledWith(expect.objectContaining({ where: { competitorSetId_mlItemId: { competitorSetId: expect.any(String), mlItemId: "MLB10" } } }));
});

it("somente selecoes ativas com preco capturado sao retornadas para a rodada", async () => {
  selectionFindMany.mockResolvedValue([{ mlItemId: "MLB1", isActive: true, lastCapturedPrice: 100 }, { mlItemId: "MLB2", isActive: false, lastCapturedPrice: 120 }]);
  await expect(getActiveCompetitorSelections("parent")).resolves.toEqual([expect.objectContaining({ mlItemId: "MLB1" })]);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/pricing-competitor-set.test.ts`

Expected: FAIL because `@/lib/pricing-competitor-set` does not exist.

- [ ] **Step 3: Add the Prisma models and relations**

Add the root relation to `ProductReview` and the snapshot relation to `PricingCompetitor` using names that do not collide with existing relations:

```prisma
competitorSetAsRoot ProductMlCompetitorSet? @relation("CompetitorSetRoot")
```

Create the models:

```prisma
model ProductMlCompetitorSet {
  id                    String                         @id @default(cuid())
  rootProductReviewId   String                         @unique
  status                String                         @default("needs_review")
  identityFingerprint   String
  lastRefreshedAt       DateTime?
  createdAt             DateTime                       @default(now())
  updatedAt             DateTime                       @updatedAt
  rootProduct           ProductReview                  @relation("CompetitorSetRoot", fields: [rootProductReviewId], references: [id], onDelete: Cascade)
  selections            ProductMlCompetitorSelection[]
}

model ProductMlCompetitorSelection {
  id                    String                @id @default(cuid())
  competitorSetId       String
  mlItemId              String
  sellerId              String?
  catalogProductId      String?
  title                 String?
  permalink             String?
  imageUrl              String?
  attributes            String?
  rawData               String?
  isActive              Boolean               @default(true)
  lastCapturedPrice     Float?
  lastCapturedAt        DateTime?
  lastCaptureStatus     String                @default("selected")
  selectedById          String?
  selectedByEmail       String?
  selectedAt            DateTime              @default(now())
  createdAt             DateTime              @default(now())
  updatedAt             DateTime              @updatedAt
  competitorSet         ProductMlCompetitorSet @relation(fields: [competitorSetId], references: [id], onDelete: Cascade)
  snapshots             PricingCompetitor[]    @relation("CompetitorSelectionSnapshot")

  @@unique([competitorSetId, mlItemId])
  @@index([competitorSetId, isActive])
}
```

Add nullable `competitorSelectionId String?` and `competitorSelection ProductMlCompetitorSelection? @relation("CompetitorSelectionSnapshot", fields: [competitorSelectionId], references: [id], onDelete: SetNull)` to `PricingCompetitor`. Generate an additive migration with `npx prisma migrate dev --name add_product_ml_competitor_sets`; inspect the SQL and retain only additive tables, columns, FKs and indexes.

- [ ] **Step 4: Implement the repository module**

Implement the exported types and functions in `lib/pricing-competitor-set.ts`:

```ts
export type CuratedCompetitorSelection = {
  id: string;
  mlItemId: string;
  sellerId?: string | null;
  catalogProductId?: string | null;
  title?: string | null;
  permalink?: string | null;
  imageUrl?: string | null;
  lastCapturedPrice?: number | null;
  lastCapturedAt?: Date | null;
};

export function fingerprintPricingIdentity(product: Pick<ProductReview, "sku" | "gtin" | "brand" | "originalName" | "parentSku" | "relationType">): string
```

Use a stable JSON string from normalized values, not a random hash. `resolvePricingRoot` returns the product itself unless it is a variation; a variation must query `{ projectId, sku: parentSku, relationType: { not: "variation" } }` and throw `Produto pai da variacao nao encontrado.` if absent. `upsertCuratedCompetitorSelections` creates/updates the set with the current fingerprint and upserts by the schema unique key inside one transaction.

- [ ] **Step 5: Run focused verification**

Run: `npx vitest run tests/pricing-competitor-set.test.ts && npx prisma generate && npx tsc --noEmit`

Expected: all tests pass, Prisma client generates, TypeScript exits 0.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations lib/pricing-competitor-set.ts tests/pricing-competitor-set.test.ts
git commit -m "feat(precificacao): persistir conjuntos de concorrentes ML"
```

## Task 2: Sessao escopada e callbacks seguros da extensao

**Files:**
- Modify: `lib/auth-token.ts`
- Modify: `middleware.ts`
- Create: `app/api/products/[id]/ml-competitors/session/route.ts`
- Create: `app/api/products/[id]/ml-competitors/browser-select/route.ts`
- Create: `tests/ml-competitor-session-route.test.ts`
- Create: `tests/ml-competitor-browser-select-route.test.ts`

**Interfaces:**
- Consumes `resolvePricingRoot` and `upsertCuratedCompetitorSelections` from Task 1.
- Produces `POST /api/products/:id/ml-competitors/session` accepting `{ mode?: "select" | "refresh" }` and returning `{ ok, rootProductId, flowId, callbackUrl, searchUrl }`.
- Produces `POST /api/products/:id/ml-competitors/browser-select?token=...` accepting `{ flowId, selections }`.

- [ ] **Step 1: Write failing route tests for authorization and scoped payloads**

```ts
it("cria sessao somente para usuario com acesso ao projeto e aponta para o pai", async () => {
  getSessionUser.mockResolvedValue({ id: "u1", email: "u@x", role: "operador" });
  productFindUnique.mockResolvedValue({ id: "child", project: { ownerId: "u1" }, relationType: "variation", parentSku: "P", projectId: "p1" });
  resolvePricingRoot.mockResolvedValue({ id: "parent", projectId: "p1", originalName: "Produto Pai" });
  const res = await POST(new Request("http://localhost/api/products/child/ml-competitors/session", { method: "POST" }), { params: Promise.resolve({ id: "child" }) });
  expect((await res.json()).rootProductId).toBe("parent");
});

it("callback rejeita token cujo produto ou flowId nao corresponde", async () => {
  verifyToken.mockResolvedValue({ scope: "extension_pricing_competitors", sub: "u1", projectId: "p1", productReviewId: "parent", flowId: "f1", exp: future });
  const res = await SELECT_POST(request({ flowId: "f2", selections: [] }), { params: Promise.resolve({ id: "parent" }) });
  expect(res.status).toBe(403);
});

it("callback faz upsert de varios cards e ignora cards sem MLB id", async () => {
  const res = await SELECT_POST(request({ flowId: "f1", selections: [{ id: "MLB1", title: "A", permalink: "https://x" }, { title: "sem id" }] }), context);
  expect(upsertCuratedCompetitorSelections).toHaveBeenCalledWith(expect.objectContaining({ selections: [expect.objectContaining({ mlItemId: "MLB1" })] }));
});
```

- [ ] **Step 2: Run the new route tests to verify they fail**

Run: `npx vitest run tests/ml-competitor-session-route.test.ts tests/ml-competitor-browser-select-route.test.ts`

Expected: FAIL because the routes and token scope do not exist.

- [ ] **Step 3: Extend the token payload without weakening existing scopes**

Extend `TokenPayload` with scope `"extension_pricing_competitors"` and optional `flowId`, `productReviewId`, and `projectId`. Keep existing `session`, `extension`, `robot`, and `oauth_state` behavior unchanged.

`session/route.ts` must get the logged user, load the product with `project`, call `canAccessProject`, resolve the parent, create `flowId = crypto.randomUUID()`, and sign this payload:

```ts
{
  scope: "extension_pricing_competitors",
  sub: user.id,
  projectId: root.projectId!,
  productReviewId: root.id,
  flowId,
  exp: Math.floor(Date.now() / 1000) + 600
}
```

For `mode: "select"`, return `searchUrl` as `https://lista.mercadolivre.com.br/<encoded product name>#tmMlCompetitorInit=<encoded JSON>`. For `mode: "refresh"`, load the active selections and return the first saved permalink with `#tmMlCompetitorRefreshInit=<encoded JSON>`; the JSON contains `rootProductId`, `flowId`, product label, callback URL, and `{ mlItemId, permalink }[]`. The signed token remains in the callback URL.

- [ ] **Step 4: Implement the callback route and middleware allowance**

Add `/api/products/[id]/ml-competitors/browser-select` to the extension path set in `middleware.ts`, allowing only the new scope for that route. The route itself must call `verifyToken` again, compare token `productReviewId`, `projectId`, `sub`, and `flowId` against URL/body/database, then call `upsertCuratedCompetitorSelections`.

Normalize each browser card to this exact shape before persistence:

```ts
{ mlItemId, sellerId, catalogProductId, title, permalink, imageUrl, price, attributes, rawData }
```

Keep at most 30 valid selections per callback. Return `{ ok: true, imported, rootProductId }`.

- [ ] **Step 5: Run focused verification**

Run: `npx vitest run tests/ml-competitor-session-route.test.ts tests/ml-competitor-browser-select-route.test.ts && npx tsc --noEmit`

Expected: all tests pass and TypeScript exits 0.

- [ ] **Step 6: Commit**

```bash
git add lib/auth-token.ts middleware.ts app/api/products/[id]/ml-competitors tests/ml-competitor-session-route.test.ts tests/ml-competitor-browser-select-route.test.ts
git commit -m "feat(extensao): proteger selecao de concorrentes ML"
```

## Task 3: Modo de selecao multipla na extensao

**Files:**
- Modify: `tools/ml-pricing-extension/content.js`
- Modify: `tools/ml-pricing-extension/background.js`
- Modify: `tools/ml-pricing-extension/manifest.json`
- Modify: `tools/ml-pricing-extension/README.md`
- Create: `tests/ml-pricing-extension-content.test.ts`

**Interfaces:**
- Consumes `#tmMlCompetitorInit` from Task 2.
- Produces Chrome message `{ type: "truth-ml-competitors-submit", callbackUrl, flowId, selections }`.

- [ ] **Step 1: Write static behavior tests around the new hash mode**

```ts
it("reconhece tmMlCompetitorInit e nao inicializa truthBatchState", () => {
  expect(contentSource).toContain("tmMlCompetitorInit");
  expect(contentSource).toContain("truth-ml-competitors-submit");
});

it("envia apenas cards marcados com mlItemId e permalink", () => {
  expect(contentSource).toContain("selectedCards.filter((item) => item.id && item.permalink)");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/ml-pricing-extension-content.test.ts`

Expected: FAIL because the source has no dedicated competitor-set mode.

- [ ] **Step 3: Add a flow-local selection mode in `content.js`**

After `readHashParams()`, parse only `tmMlCompetitorInit`. Store its transient selection in a key derived from the flow, `truthMlCompetitor:<flowId>`, never in `truthBatchState` or `truthCaptureTarget`.

On search pages, inject a compact fixed panel that names the target product, shows `N selecionados`, and has `Salvar N concorrentes` plus `Cancelar`. Inject one toggle button into every `collectResultCards()` card. Reuse `cardToCompetitor(card)` but extend it best-effort with `sellerId`, `catalogProductId`, `attributes`, and `rawData` only when present; retain the existing fields when absent.

On save, send the selected cards through the background service worker. Do not navigate to a PDP and do not alter any existing batch/description/manual modes. Clear only the `truthMlCompetitor:<flowId>` key after a successful response.

- [ ] **Step 4: Add the dedicated background branch and update extension metadata/docs**

In `background.js`, map `truth-ml-competitors-submit` to `{ flowId, selections }` and POST it to its provided callback URL. Bump the manifest patch version and add a README section describing selection, persistence, refresh, and reloading the extension after deployment.

- [ ] **Step 5: Run focused verification**

Run: `npx vitest run tests/ml-pricing-extension-content.test.ts && npx tsc --noEmit`

Expected: all tests pass and TypeScript exits 0.

- [ ] **Step 6: Commit**

```bash
git add tools/ml-pricing-extension tests/ml-pricing-extension-content.test.ts
git commit -m "feat(extensao): selecionar varios concorrentes ML"
```

## Task 4: Painel e atualizacao de precos selecionados

**Files:**
- Create: `app/api/products/[id]/ml-competitors/route.ts`
- Create: `app/api/products/[id]/ml-competitors/browser-refresh/route.ts`
- Create: `components/PricingCompetitorSetPanel.tsx`
- Create: `components/PricingCompetitorSetQueue.tsx`
- Modify: `app/precificacao/page.tsx`
- Create: `tests/ml-competitor-set-route.test.ts`

**Interfaces:**
- Consumes `getActiveCompetitorSelections`, `resolvePricingRoot`, and the scoped session endpoint from Tasks 1-2.
- Produces `GET /api/products/:id/ml-competitors`, `PATCH /api/products/:id/ml-competitors`, and refresh callback `POST /browser-refresh`.

- [ ] **Step 1: Write failing tests for listing, deactivation, refresh authorization and stale price exclusion**

```ts
it("GET devolve o conjunto do pai para uma variacao autorizada", async () => {
  const res = await GET(new Request("http://localhost/api/products/child/ml-competitors"), context);
  expect((await res.json()).rootProductId).toBe("parent");
});

it("PATCH desativa somente selecao pertencente ao conjunto do produto", async () => {
  const res = await PATCH(request({ selectionId: "foreign", isActive: false }), context);
  expect(res.status).toBe(404);
});

it("refresh rejeita token de outro flow e atualiza somente o MLB selecionado", async () => {
  const res = await REFRESH_POST(request({ flowId: "f1", mlItemId: "MLB1", price: 99.9 }), context);
  expect(selectionUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lastCapturedPrice: 99.9 }) }));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/ml-competitor-set-route.test.ts`

Expected: FAIL because routes and UI data contract do not exist.

- [ ] **Step 3: Implement CRUD/refresh routes with project authorization**

`GET` returns root product information, set status, selections and the current arithmetic mean of active selections with a `lastCapturedPrice`.

`PATCH` accepts exactly `{ selectionId, isActive }`, loads the set through the root product, and returns 404 if the selection is outside that set. It must never hard-delete a selected listing.

`browser-refresh` uses the same scoped-token checks as Task 2 and accepts exactly `{ flowId, mlItemId, price, available, rawData }`. It changes `lastCapturedAt`, `lastCapturedPrice`, and `lastCaptureStatus` to `updated` when `price > 0`; otherwise `unavailable`. It also updates `ProductMlCompetitorSet.lastRefreshedAt`.

- [ ] **Step 4: Implement the two React components**

`PricingCompetitorSetPanel` receives `{ productId, productName, initialSet }`. It shows active count, last update, live stored mean, a table/list of selected listings with external links, and icon controls to deactivate/reactivate. Its `Vincular concorrentes no ML` button calls the session route and `window.open(data.searchUrl, "_blank", "noopener,noreferrer")`.

`PricingCompetitorSetQueue` receives product-pai summaries. It renders only products with no active selection, `status === "stale"`, or no successful refresh. Place it above `Ultima rodada` in `app/precificacao/page.tsx` only when a project is selected. Query only project products where `relationType != "variation"`.

- [ ] **Step 5: Extend the extension refresh mode**

Extend Task 3's panel with `tmMlCompetitorRefreshInit`: it opens each stored permalink in sequence, extracts current card/PDP price, sends one `truth-ml-competitors-refresh` message per `mlItemId`, and uses a flow-specific storage key. Preserve the existing modes and show explicit `indisponivel` when price cannot be read.

- [ ] **Step 6: Run focused verification**

Run: `npx vitest run tests/ml-competitor-set-route.test.ts tests/ml-pricing-extension-content.test.ts && npx tsc --noEmit`

Expected: all tests pass and TypeScript exits 0.

- [ ] **Step 7: Commit**

```bash
git add app/api/products/[id]/ml-competitors components/PricingCompetitorSetPanel.tsx components/PricingCompetitorSetQueue.tsx app/precificacao/page.tsx tools/ml-pricing-extension tests
git commit -m "feat(precificacao): gerenciar conjunto curado de concorrentes"
```

## Task 5: Usar somente concorrentes curados em rodadas de projeto

**Files:**
- Modify: `lib/pricing-engine.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Modify: `tests/pricing-engine-catalog-resolution.test.ts`
- Modify: `tests/generate-ml-prices-route.test.ts`

**Interfaces:**
- Consumes `getActiveCompetitorSelections` from Task 1.
- Extends `calculatePricingForRow(row, webhookUrl, productReviewId?, options?)` with:

```ts
type PricingCalculationOptions = {
  curatedCompetitors?: PricingCompetitorInput[];
  suppressAutomaticCompetitors?: boolean;
};
```

- [ ] **Step 1: Write failing tests for source priority**

```ts
it("concorrentes curados substituem busca de catalogo e preservam os ML ids", async () => {
  const result = await calculatePricingForRow(row, null, "pr1", {
    curatedCompetitors: [{ mlItemId: "MLB1", title: "Escolhido", price: 100, isValidForPricing: true }],
    suppressAutomaticCompetitors: true
  });
  expect(result.competitors).toEqual([expect.objectContaining({ mlItemId: "MLB1", price: 100 })]);
  expect(executeMlLookup).not.toHaveBeenCalledWith(expect.objectContaining({ route: "pricing_competitors" }));
});

it("produto de projeto sem conjunto suprime fallback e retorna zero concorrentes", async () => {
  const result = await calculatePricingForRow(row, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });
  expect(result.competitorCount).toBe(0);
  expect(result.competitivenessStatus).toBe("Sem concorrentes atualizados");
});

it("rota de projeto passa selecoes ativas como concorrentes curados", async () => {
  expect(calculatePricingForRow).toHaveBeenCalledWith(expect.any(Object), null, "pr1", expect.objectContaining({ suppressAutomaticCompetitors: true }));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts tests/generate-ml-prices-route.test.ts`

Expected: FAIL because the fourth argument and curated source path do not exist.

- [ ] **Step 3: Implement explicit competitor source priority in the engine**

Add the fourth optional argument while leaving existing callers unchanged. When `curatedCompetitors` is defined, use a deduplicated copy of it directly; do not call `resolveCatalogProducts` or `fetchCompetitors`. When `suppressAutomaticCompetitors` is true and no curated price is supplied, use `[]` and set the post-calculation market status to exactly `Sem concorrentes atualizados`.

Do not change fee, shipping, suggested-price, CSV, or standalone spreadsheet behavior.

- [ ] **Step 4: Integrate the project route and snapshot relation**

Fetch active selections alongside each project product. Map each selection with `lastCapturedPrice != null` into `PricingCompetitorInput`, call the engine with the new options, and create each `PricingCompetitor` with `competitorSelectionId` from the matching selection. Do not include selections with stale/missing price in the average.

Keep the existing aggregate mirror for suggested price, shipping, and fees. Set `mlCompetitorAverage` from the curated snapshot only, never from a heuristic fallback.

- [ ] **Step 5: Run focused verification**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts tests/generate-ml-prices-route.test.ts && npx tsc --noEmit`

Expected: all tests pass and TypeScript exits 0.

- [ ] **Step 6: Commit**

```bash
git add lib/pricing-engine.ts app/api/projects/[id]/generate-ml-prices/route.ts tests/pricing-engine-catalog-resolution.test.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(precificacao): usar concorrentes curados por projeto"
```

## Task 6: Sincronizacao de revisao e correcao da rota legada

**Files:**
- Modify: `app/api/pricing/competitors/review/route.ts`
- Modify: `app/api/pricing/competitors/browser-search/route.ts`
- Create: `tests/pricing-competitors-review-route.test.ts`
- Create: `tests/pricing-competitors-browser-search-route.test.ts`

**Interfaces:**
- Consumes `PricingProductResult.productReviewId` and the existing `PricingCompetitor` snapshots.
- Produces a reviewed aggregate mirrored to the product when `productReviewId` is present.

- [ ] **Step 1: Write failing regression tests**

```ts
it("revisao de rodada de projeto sincroniza media, quantidade e data no ProductReview", async () => {
  resultFindUnique.mockResolvedValue({ id: "r1", productReviewId: "pr1", suggestedPrice: 120, competitors: [{ id: "c1", price: 100 }] });
  await POST(request({ productResultId: "r1", validCompetitorIds: ["c1"] }));
  expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "pr1" }, data: expect.objectContaining({ mlCompetitorAverage: 100, mlPricedAt: expect.any(Date) }) }));
});

it("importacao legada nao tenta gravar categoryId ausente no schema", async () => {
  await POST_BROWSER(request({ productResultId: "r1", competitors: [{ id: "MLB1", category_id: "MLB1", price: 10 }] }));
  expect(pricingCompetitorCreate).toHaveBeenCalledWith({ data: expect.not.objectContaining({ categoryId: expect.anything() }) });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/pricing-competitors-review-route.test.ts tests/pricing-competitors-browser-search-route.test.ts`

Expected: FAIL because review does not mirror aggregates and browser import still contains `categoryId`.

- [ ] **Step 3: Implement the narrow fixes**

After `pricingProductResult.update`, if `result.productReviewId` is non-null, update that product with `mlCompetitorAverage`, `mlPricedAt`, and preserve the existing suggested price/shipping/fee values unless a new value is already available from the result. Do not update a product for an avulsa result with `productReviewId === null`.

Remove `categoryId` from the `data` object in `browser-search/route.ts`; preserve it inside `rawData` because that field already stores the full browser card.

- [ ] **Step 4: Run focused verification**

Run: `npx vitest run tests/pricing-competitors-review-route.test.ts tests/pricing-competitors-browser-search-route.test.ts && npx tsc --noEmit`

Expected: all tests pass and TypeScript exits 0.

- [ ] **Step 5: Run full verification and commit**

Run: `npm test && npx tsc --noEmit`

Expected: all Vitest files pass and TypeScript exits 0.

```bash
git add app/api/pricing/competitors tests/pricing-competitors-review-route.test.ts tests/pricing-competitors-browser-search-route.test.ts
git commit -m "fix(precificacao): sincronizar revisao e importacao legada"
```

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-07-25-conjunto-concorrentes-ml.md`. Two execution options:

1. **Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints.
