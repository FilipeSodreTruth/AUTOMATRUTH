# Central de revisão da precificação — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralizar a revisão individual da precificação do Mercado Livre, preservar a geração em massa e impedir aprovações com categoria não confirmada.

**Architecture:** A resolução de categoria será um domínio independente, com estados persistidos e prioridade para anúncio confirmado ou GTIN exato. O backend continuará cotando comissão e frete pela API oficial e passará a proteger simulação, aprovação e recálculo por categoria. A interface Mercado Livre será dividida em lista lateral e painel de revisão, reutilizando o simulador, o modal de concorrentes e o publicador Bling existentes.

**Tech Stack:** Next.js 15, React 19, TypeScript, Prisma 5/PostgreSQL, Vitest/Happy DOM, API oficial do Mercado Livre e API v3 do Bling.

## Global Constraints

- A precificação continua sendo gerada em massa.
- A revisão e aprovação continuam sendo feitas produto por produto.
- Preço, Clássico/Premium, frete, reputação, imposto e taxas extras permanecem editáveis.
- Comissão, custo de envio, recebível, lucro e margem continuam vindo da cotação oficial do Mercado Livre.
- Concorrentes são opcionais e não determinam obrigatoriamente a categoria.
- Categoria sugerida pode produzir estimativa, mas nunca pode ser aprovada.
- Alterar categoria invalida a aprovação anterior e recalcula os quatro cenários.
- Envio ao Bling continua em massa, com prévia, confirmação final e preço promocional zerado.
- A interface e as fórmulas da Shopee não serão redesenhadas.
- Toda migration deve ser aplicada em produção somente após autorização explícita do usuário.
- Toda validação de navegador deve usar Chrome visível; não usar modo headless e não fechar o navegador.

---

## File Structure

### New files

- `lib/ml-pricing-category.ts`: tipos, validação e resolução oficial da categoria.
- `lib/ml-pricing-result-matrix.ts`: monta a matriz Clássico/Premium × frete e transforma a resposta oficial em dados persistíveis.
- `app/api/pricing/results/[id]/category/route.ts`: atualiza sugestões e confirma/troca categoria com recálculo.
- `components/pricing/PricingWorkspace.tsx`: estado compartilhado da revisão, aprovação, seleção e publicação.
- `components/pricing/PricingProductList.tsx`: busca, filtros, seleção e navegação.
- `components/pricing/MlPricingReviewPanel.tsx`: composição da revisão do produto selecionado.
- `components/pricing/MlCategoryConfirmation.tsx`: estado, sugestões e confirmação de categoria.
- `components/pricing/MlMarketPosition.tsx`: resumo de posição frente aos concorrentes.
- `tests/ml-pricing-category.test.ts`: resolução de categoria.
- `tests/pricing-category-route.test.ts`: confirmação, recálculo, concorrência e invalidação.
- `prisma/migrations/20260728180000_ml_pricing_category_confirmation/migration.sql`: persistência dos estados de categoria.

### Modified files

- `prisma/schema.prisma`: campos de categoria no resultado.
- `lib/pricing-engine.ts`: aceitar categoria resolvida sem refazer fallback silencioso.
- `app/api/projects/[id]/generate-ml-prices/route.ts`: usar decisão confirmada, resolver categoria e persistir origem/sugestões.
- `app/api/pricing/results/[id]/simulate/route.ts`: recusar categoria não confirmada para cotação aprovável.
- `lib/marketplace-pricing.ts`: incluir estado/revisão da categoria no hash e bloquear aprovação insegura.
- `app/precificacao/page.tsx`: carregar novos campos e substituir blocos verticais pelo workspace.
- `components/PricingDecisionTable.tsx`: manter utilitários/simulador e remover a antiga duplicação de lista/aprovação.
- `components/BlingPricePublisher.tsx`: aceitar apresentação aderente sem alterar o protocolo de prévia/push.
- `tests/marketplace-pricing-schema.test.ts`: contrato da migration.
- `tests/generate-ml-prices-route.test.ts`: prioridade e persistência da categoria.
- `tests/pricing-approval-route.test.ts`: bloqueio e invalidação.
- `tests/pricing-marketplace-ui.test.ts`: workspace, navegação, categoria e publicação.
- `tests/pricing-decision-table.test.ts`: preservação do ciclo de cotação.

---

### Task 1: Persist category trust state

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260728180000_ml_pricing_category_confirmation/migration.sql`
- Modify: `tests/marketplace-pricing-schema.test.ts`
- Create: `lib/ml-pricing-category.ts`
- Test: `tests/ml-pricing-category.test.ts`

**Interfaces:**
- Produces:

```ts
export type MlPricingCategoryStatus =
  | "confirmed_listing"
  | "confirmed_catalog"
  | "confirmed_manual"
  | "suggested"
  | "missing";

export type MlCategorySuggestion = {
  categoryId: string;
  categoryName: string;
  domainId: string | null;
  domainName: string | null;
};

export function isConfirmedMlPricingCategory(
  status: string | null | undefined
): boolean;

export function parseMlCategorySuggestions(
  value: string | null | undefined
): MlCategorySuggestion[];
```

- [ ] **Step 1: Write failing schema and domain tests**

Add assertions that `PricingProductResult` contains:

```ts
categoryStatus       String    @default("suggested")
categorySuggestions  String?
categoryConfirmedAt  DateTime?
categoryRevision     Int       @default(0)
```

Add table-driven tests:

```ts
it.each([
  ["confirmed_listing", true],
  ["confirmed_catalog", true],
  ["confirmed_manual", true],
  ["suggested", false],
  ["missing", false],
  [null, false]
])("classifica confiança %s", (status, expected) => {
  expect(isConfirmedMlPricingCategory(status)).toBe(expected);
});
```

Test that malformed JSON, duplicate IDs, empty IDs and more than three
suggestions are normalized safely.

- [ ] **Step 2: Run tests and verify RED**

Run:

```bash
npx vitest run tests/marketplace-pricing-schema.test.ts tests/ml-pricing-category.test.ts
```

Expected: failures for missing schema fields and missing module exports.

- [ ] **Step 3: Add schema and migration**

Add the four Prisma fields and create:

```sql
ALTER TABLE "PricingProductResult"
ADD COLUMN "categoryStatus" TEXT NOT NULL DEFAULT 'suggested',
ADD COLUMN "categorySuggestions" TEXT,
ADD COLUMN "categoryConfirmedAt" TIMESTAMP(3),
ADD COLUMN "categoryRevision" INTEGER NOT NULL DEFAULT 0;
```

The default intentionally treats every historical `categoryId` as unconfirmed.

- [ ] **Step 4: Implement category value helpers**

Implement strict status handling and canonical suggestion parsing:

```ts
const CONFIRMED = new Set([
  "confirmed_listing",
  "confirmed_catalog",
  "confirmed_manual"
]);

export function isConfirmedMlPricingCategory(status: string | null | undefined) {
  return typeof status === "string" && CONFIRMED.has(status);
}
```

`parseMlCategorySuggestions` must return at most three unique valid
`MLB...` category IDs with trimmed names.

- [ ] **Step 5: Generate Prisma Client and verify GREEN**

Run:

```bash
npx prisma generate
npx vitest run tests/marketplace-pricing-schema.test.ts tests/ml-pricing-category.test.ts
```

Expected: both files pass.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260728180000_ml_pricing_category_confirmation/migration.sql lib/ml-pricing-category.ts tests/marketplace-pricing-schema.test.ts tests/ml-pricing-category.test.ts
git commit -m "feat(pricing): persistir confiança da categoria ML"
```

---

### Task 2: Resolve official category during bulk generation

**Files:**
- Modify: `lib/ml-pricing-category.ts`
- Modify: `lib/pricing-engine.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Modify: `tests/ml-pricing-category.test.ts`
- Modify: `tests/generate-ml-prices-route.test.ts`

**Interfaces:**
- Consumes: category types from Task 1.
- Produces:

```ts
export type ConfirmedMlCandidate = {
  mlItemId: string | null;
  mlProductId: string | null;
};

export type ResolvedMlPricingCategory = {
  categoryId: string | null;
  categoryName: string | null;
  categoryStatus: MlPricingCategoryStatus;
  categorySuggestions: MlCategorySuggestion[];
  categoryConfirmedAt: Date | null;
};

export async function resolveMlPricingCategory(input: {
  productName: string;
  gtin: string | null;
  confirmedCandidate: ConfirmedMlCandidate | null;
}): Promise<ResolvedMlPricingCategory>;
```

`PricingCalculationOptions` additionally accepts:

```ts
resolvedCategory?: {
  categoryId: string | null;
  categoryName: string | null;
};
```

- [ ] **Step 1: Write resolver failure cases**

Cover this exact priority:

1. confirmed `mlItemId` → `GET /items/{id}` → `confirmed_listing`;
2. confirmed `mlProductId` → `GET /products/{id}` → `confirmed_listing`;
3. exact GTIN search → `confirmed_catalog`;
4. title predictor with `limit=3` → `suggested`;
5. no valid response → `missing`.

Assert that failure to refresh a confirmed candidate does not trust its stored
category silently; it continues to GTIN/predictor.

- [ ] **Step 2: Run resolver test and verify RED**

Run:

```bash
npx vitest run tests/ml-pricing-category.test.ts
```

Expected: failures for the missing network resolver.

- [ ] **Step 3: Implement official resolution**

Use `meliFetch` only:

```ts
const item = await meliFetch(`/items/${encodeURIComponent(mlItemId)}`, {});
const product = await meliFetch(`/products/${encodeURIComponent(mlProductId)}`, {});
const gtin = await meliFetch("/products/search", {
  query: { status: "active", site_id: "MLB", product_identifier: input.gtin }
});
const predicted = await meliFetch("/sites/MLB/domain_discovery/search", {
  query: { q: input.productName, limit: 3 }
});
```

Resolve a category name through `/categories/{categoryId}` when the item or
catalog response supplies only the ID. Never log tokens or full product
payloads.

- [ ] **Step 4: Write failing generation-route tests**

Change the product fixture to contain:

```ts
decisions: [{
  candidate: {
    mlItemId: "MLB-CONFIRMED",
    mlProductId: null
  }
}]
```

Assert:

- the nested query requests the latest confirmed decision;
- the old top-score `candidates.take: 1` query is removed;
- the resolved category is passed to `calculatePricingForRow`;
- `categoryStatus`, serialized suggestions and confirmation date are
  persisted;
- a `missing` result cannot inherit the engine's own fallback category.

- [ ] **Step 5: Make the pricing engine honor explicit resolution**

Use presence of `resolvedCategory`, including a null ID, to bypass the final
fallback:

```ts
const hasResolvedCategory = options?.resolvedCategory !== undefined;
const categoryId = hasResolvedCategory
  ? options.resolvedCategory!.categoryId
  : normalized.categoryId ||
    category?.category_id ||
    firstProduct(domainLookup || firstLookup)?.category_id ||
    firstCompetitorCategoryId(competitors);
```

Apply the same rule to `categoryName`.

- [ ] **Step 6: Integrate resolver in generation**

Query:

```ts
decisions: {
  where: { decision: "confirmed", candidateId: { not: null } },
  orderBy: { createdAt: "desc" },
  take: 1,
  select: {
    candidate: {
      select: { mlItemId: true, mlProductId: true }
    }
  }
}
```

Resolve before calculating, pass `resolvedCategory`, and persist:

```ts
categoryStatus: resolution.categoryStatus,
categorySuggestions: JSON.stringify(resolution.categorySuggestions),
categoryConfirmedAt: resolution.categoryConfirmedAt
```

- [ ] **Step 7: Verify generation tests**

Run:

```bash
npx vitest run tests/ml-pricing-category.test.ts tests/generate-ml-prices-route.test.ts
```

Expected: all pass; existing matrix assertions still show four official
scenario calls.

- [ ] **Step 8: Commit**

```bash
git add lib/ml-pricing-category.ts lib/pricing-engine.ts app/api/projects/[id]/generate-ml-prices/route.ts tests/ml-pricing-category.test.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(pricing): resolver categoria ML na geração em massa"
```

---

### Task 3: Confirm category and recalculate the official matrix

**Files:**
- Create: `lib/ml-pricing-result-matrix.ts`
- Create: `app/api/pricing/results/[id]/category/route.ts`
- Create: `tests/pricing-category-route.test.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`

**Interfaces:**
- Produces:

```ts
export type MlPricingMatrixInput = {
  categoryId: string;
  initialPrice: number;
  cost: number;
  desiredMarginPercent: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
};

export async function quoteMlPricingMatrix(
  input: MlPricingMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}>;
```

Endpoint contracts:

```ts
POST /api/pricing/results/:id/category
body: { action: "refresh" }

PUT /api/pricing/results/:id/category
body: { categoryId: "MLB123" }

success:
{
  ok: true,
  result: {
    categoryId: string,
    categoryName: string,
    categoryStatus: "confirmed_manual",
    categoryConfirmedAt: string,
    categoryRevision: number,
    suggestedPrice: number,
    marketplaceFeePercent: number,
    marketplaceFeeAmount: number,
    fixedFeeAmount: number,
    shippingCostAmount: number,
    buyerFreeShipping: boolean,
    listingTypeId: "gold_special" | "gold_pro",
    scenarios: PricingDecisionResult["scenarios"]
  },
  approvalInvalidated: boolean
}
```

- [ ] **Step 1: Write failing matrix tests**

Assert exactly four calls:

```ts
[
  ["gold_special", false],
  ["gold_special", true],
  ["gold_pro", false],
  ["gold_pro", true]
]
```

Assert that paid-freight scenarios marked `mandatoryFreeShipping` are omitted
from persistence and that the selected scenario follows the current listing
type plus mandatory-free-shipping rule.

- [ ] **Step 2: Write failing route tests**

Cover:

- unauthenticated `401`;
- inaccessible result `404`;
- Shopee result `422`;
- refresh returns up to three suggestions without replacing a confirmed
  category;
- confirmation rejects IDs outside stored suggestions;
- official `/categories/{id}` validation failure returns `422`;
- API quote happens before the database transaction;
- optimistic update checks `categoryRevision`;
- conflict returns `409`;
- success increments `categoryRevision`, replaces/upserts the four scenarios,
  updates result aggregates and marks approved ML approval as `stale`;
- absence of a valid selected scenario does not confirm the category; a paid
  scenario omitted only because free shipping is mandatory does not invalidate
  the corresponding valid free-shipping scenario.

- [ ] **Step 3: Run tests and verify RED**

Run:

```bash
npx vitest run tests/pricing-category-route.test.ts
```

Expected: module/route not found.

- [ ] **Step 4: Extract shared matrix logic**

Move the four-combination code from `generate-ml-prices/route.ts` into
`quoteMlPricingMatrix`. Keep all network calls outside Prisma transactions.
Return normalized scenario persistence data from a pure helper so generation
and category confirmation use identical field mapping.

- [ ] **Step 5: Implement refresh**

For `action: "refresh"`, call the title predictor with `limit=3`, store the
canonical suggestions, and leave `categoryStatus`, `categoryId` and existing
approval untouched.

- [ ] **Step 6: Implement confirmation with optimistic concurrency**

Read the result and `categoryRevision`, validate access and selected suggestion,
validate the category through the official category endpoint, quote the matrix,
then transact:

```ts
const updated = await database.pricingProductResult.updateMany({
  where: { id, categoryRevision: observedRevision },
  data: {
    categoryId,
    categoryName,
    categoryStatus: "confirmed_manual",
    categoryConfirmedAt: now,
    categoryRevision: { increment: 1 },
    // selected aggregate fields
  }
});
if (updated.count !== 1) throw new CategoryConflictError();
```

Upsert scenarios by
`pricingProductResultId_listingTypeId_buyerShippingStatus` and mark existing
approved ML approvals for the same product/project as `stale`.

- [ ] **Step 7: Verify route and generation tests**

Run:

```bash
npx vitest run tests/pricing-category-route.test.ts tests/generate-ml-prices-route.test.ts
```

Expected: all pass and both flows share the same matrix contract.

- [ ] **Step 8: Commit**

```bash
git add lib/ml-pricing-result-matrix.ts app/api/pricing/results/[id]/category/route.ts app/api/projects/[id]/generate-ml-prices/route.ts tests/pricing-category-route.test.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(pricing): confirmar categoria e recotar matriz ML"
```

---

### Task 4: Enforce category confirmation in simulation and approval

**Files:**
- Modify: `app/api/pricing/results/[id]/simulate/route.ts`
- Modify: `lib/marketplace-pricing.ts`
- Modify: `tests/pricing-approval-route.test.ts`
- Create or modify: `tests/pricing-simulate-route.test.ts`

**Interfaces:**
- Consumes: `isConfirmedMlPricingCategory`.
- Changes the ML approval snapshot calculation to include:

```ts
categoryId
categoryStatus
categoryRevision
categoryConfirmedAt
```

- [ ] **Step 1: Write failing approval tests**

Assert that ML approval returns `422` for `suggested` and `missing`, while
`confirmed_listing`, `confirmed_catalog` and `confirmed_manual` can proceed.
Assert that incrementing `categoryRevision` changes `sourceHash` and makes an
existing approval stale.

- [ ] **Step 2: Write failing simulation tests**

Assert:

- a suggested category can return a clearly marked estimate only when
  `allowUnconfirmedCategory: true`;
- the default request cannot produce an approval candidate from an
  unconfirmed category;
- confirmed categories preserve the existing official response contract.

The browser uses `allowUnconfirmedCategory: true` only to display estimates;
the response includes `approvalEligible: false`.

- [ ] **Step 3: Run tests and verify RED**

Run:

```bash
npx vitest run tests/pricing-approval-route.test.ts tests/pricing-simulate-route.test.ts
```

- [ ] **Step 4: Add strict approval guard**

Extend `ApprovalResult`, select the category fields and fail before external
quotation:

```ts
if (
  marketplace === "mercado_livre" &&
  !isConfirmedMlPricingCategory(result.categoryStatus)
) {
  throw new MarketplaceApprovalError(
    "Confirme a categoria do Mercado Livre antes de aprovar.",
    422
  );
}
```

Include the four category fields in `buildApprovalSourceHash` and in the ML
calculation snapshot.

- [ ] **Step 5: Add simulation eligibility**

Parse the optional boolean, return:

```ts
{
  ok: true,
  approvalEligible: isConfirmedMlPricingCategory(result.categoryStatus),
  scenarios
}
```

Reject invalid/missing category IDs exactly as before.

- [ ] **Step 6: Verify GREEN**

Run:

```bash
npx vitest run tests/pricing-approval-route.test.ts tests/pricing-simulate-route.test.ts
```

- [ ] **Step 7: Commit**

```bash
git add app/api/pricing/results/[id]/simulate/route.ts lib/marketplace-pricing.ts tests/pricing-approval-route.test.ts tests/pricing-simulate-route.test.ts
git commit -m "fix(pricing): bloquear aprovação ML sem categoria confirmada"
```

---

### Task 5: Build the workspace shell and compact product list

**Files:**
- Create: `components/pricing/PricingProductList.tsx`
- Create: `components/pricing/PricingWorkspace.tsx`
- Modify: `components/PricingDecisionTable.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts`

**Interfaces:**
- Produces:

```ts
export type PricingWorkspaceFilter =
  | "all"
  | "pending"
  | "alerts"
  | "approved";

export type PricingWorkspaceResult = PricingDecisionResult & {
  categoryStatus: MlPricingCategoryStatus;
  categorySuggestions: string | null;
  categoryConfirmedAt: string | Date | null;
  categoryRevision: number;
  variationCount: number;
};

export type PricingWorkspaceProps = {
  projectId: string;
  runId: string;
  configuredStoreId?: string | null;
  results: PricingWorkspaceResult[];
  competitorProducts: PricingCompetitorProductSummary[];
};
```

`PricingWorkspace` keeps:

```ts
selectedResultId: string | null
query: string
filter: PricingWorkspaceFilter
approvals: Record<string, MarketplaceApproval>
selectedApprovalIds: Set<string>
simulationApprovals: Record<string, MlApprovalCandidate>
competitorSets: Record<string, PricingCompetitorSetData>
```

- [ ] **Step 1: Write failing workspace tests**

Render three products and assert:

- the first visible pending product is selected initially;
- clicking another list item changes only the review panel;
- search by SKU and name works;
- filters classify category warnings as alerts;
- previous/next follow the filtered order;
- approval and selection survive navigation between products;
- only one simulator/review panel exists in the DOM.

- [ ] **Step 2: Run UI test and verify RED**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts
```

- [ ] **Step 3: Implement pure list filtering**

Export and test:

```ts
export function filterWorkspaceResults(
  results: PricingWorkspaceResult[],
  filter: PricingWorkspaceFilter,
  query: string,
  approvals: Record<string, MarketplaceApproval>
): PricingWorkspaceResult[];
```

`alerts` includes unconfirmed/missing category, unavailable quote, negative
profit or above-market decision. `pending` excludes approved current results.

- [ ] **Step 4: Implement the responsive shell**

Desktop uses `grid-template-columns: minmax(260px, 32%) minmax(0, 1fr)`.
Mobile stacks a bounded product list above the review panel. Use buttons with
`aria-current` for the active product and preserve keyboard navigation.

- [ ] **Step 5: Move shared approval/selection state**

Move the current approval and publisher selection logic out of the duplicated
approval list in `PricingDecisionTable` into `PricingWorkspace`. Keep request
tokens and abort behavior unchanged.

- [ ] **Step 6: Verify workspace tests**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table.test.ts
```

Expected: new workspace tests and old simulator lifecycle tests pass.

- [ ] **Step 7: Commit**

```bash
git add components/pricing/PricingProductList.tsx components/pricing/PricingWorkspace.tsx components/PricingDecisionTable.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): criar workspace de revisão por produto"
```

---

### Task 6: Add category, current competitor set and focused simulator

**Files:**
- Create: `components/pricing/MlCategoryConfirmation.tsx`
- Create: `components/pricing/MlMarketPosition.tsx`
- Create: `components/pricing/MlPricingReviewPanel.tsx`
- Modify: `components/PricingDecisionTable.tsx`
- Modify: `components/PricingCompetitorSetPanel.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts`
- Modify: `tests/pricing-decision-table.test.ts`

**Interfaces:**
- `MlCategoryConfirmation`:

```ts
type Props = {
  result: PricingWorkspaceResult;
  busy: boolean;
  onUpdated(next: PricingWorkspaceResult): void;
};
```

- `MlMarketPosition`:

```ts
type Props = {
  simulatedPrice: number | null;
  competitorSet: PricingCompetitorSetData;
  onReview(): void;
};
```

`PricingCompetitorSetPanel` gains:

```ts
presentation?: "page" | "dialog";
```

The `dialog` presentation removes outer page spacing while preserving link,
refresh and activation actions.

- [ ] **Step 1: Write failing category UI tests**

Assert:

- confirmed listing/catalog/manual states show ID, name and origin;
- suggested state renders up to three choices;
- missing state renders `Tentar categorizar novamente`;
- approval is disabled until confirmation succeeds;
- selecting a suggestion calls `PUT /api/pricing/results/:id/category`;
- returned scenarios and aggregates replace the product in workspace state;
- request conflict keeps the selection and shows the server message.

- [ ] **Step 2: Write failing market-position tests**

For simulated price `R$ 30`, average `R$ 27,90`, assert the panel shows:

```text
R$ 2,10 acima da média
R$ 24,90 — R$ 31,90
Ver concorrentes (6)
```

Also cover below market, within a one-cent equality boundary and no
competitors.

- [ ] **Step 3: Run UI tests and verify RED**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table.test.ts
```

- [ ] **Step 4: Implement category confirmation UI**

Use POST refresh and PUT confirmation contracts from Task 3. Disable controls
during the active operation, discard stale responses using a generation token,
and call `router.refresh()` only after local state is committed.

- [ ] **Step 5: Implement market summary**

Derive min, average, max and count from the active selections with a captured
price in the persistent competitor set. Compute comparison from the currently
simulated price, not only the persisted recommended price:

```ts
const difference = simulatedPrice - competitorAverage;
const differencePercent = difference / competitorAverage * 100;
```

Keep the existing competitor modal behind the secondary button. Add an
`onSetChange` callback that replaces the selected product's competitor set in
workspace state without reloading the page. The modal contains the existing
`PricingCompetitorSetPanel`, so `Vincular concorrentes no ML`, refresh and
activation/deactivation remain available. Market aggregates are derived from
that set on every render and therefore also survive a page reload when the
server passes the latest set.

- [ ] **Step 6: Compose focused review panel**

Order:

1. identity and variation count;
2. category;
3. market summary;
4. existing `ProductSimulator`;
5. approval summary;
6. previous, next and approve/revoke actions.

Pass `approvalEligible` from category state and the latest simulation response
into the approval candidate. Never enable approval while a price quote is
loading or stale.

- [ ] **Step 7: Verify UI and simulator**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table.test.ts
```

- [ ] **Step 8: Commit**

```bash
git add components/pricing/MlCategoryConfirmation.tsx components/pricing/MlMarketPosition.tsx components/pricing/MlPricingReviewPanel.tsx components/PricingDecisionTable.tsx components/PricingCompetitorSetPanel.tsx tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table.test.ts
git commit -m "feat(pricing): centralizar categoria simulação e mercado"
```

---

### Task 7: Make Bling publication sticky and remove the old vertical flow

**Files:**
- Modify: `components/BlingPricePublisher.tsx`
- Modify: `components/pricing/PricingWorkspace.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts`

**Interfaces:**
- Add presentation prop without changing API behavior:

```ts
type Props = {
  // existing props
  presentation?: "panel" | "sticky-bar";
};
```

- [ ] **Step 1: Write failing integration tests**

Assert for Mercado Livre:

- only `PricingWorkspace` renders the result flow;
- the old standalone approval list and bottom competitor queue are absent;
- the page still loads the persistent competitor sets and passes them to the
  workspace;
- `Ver concorrentes` opens the selected product's
  `PricingCompetitorSetPanel`;
- publisher bar shows approved and selected counts;
- preview and confirm buttons keep existing request bodies;
- changing products does not clear selection;
- preview still shows parent and variations with
  `newPromotionalPriceCents: 0`.
- variation counts come from a `ProductReview.groupBy({ by: ["parentSku"] })`
  query scoped to `relationType: "variation"` and are mapped by parent SKU.

Assert for Shopee:

- `ShopeePricingPanel` and `ShopeePricingTable` still render;
- no ML workspace or category control renders;
- Shopee approval and Bling publisher behavior is unchanged.

- [ ] **Step 2: Run UI test and verify RED**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts
```

- [ ] **Step 3: Add sticky-bar presentation**

Reuse `start`, `createPreview` and `push`; change only layout. Apply
`position: sticky`, a safe top offset below the application header, selected
count and configured-channel state. Do not create another publisher instance.

- [ ] **Step 4: Simplify page composition**

For Mercado Livre render:

```tsx
<MlPricingPanel projectId={currentProject.id} />
<PricingWorkspace
  projectId={currentProject.id}
  runId={latestRun.id}
  configuredStoreId={currentMarketplaceConfig?.blingStoreId}
  results={results}
  competitorProducts={competitorQueue}
/>
```

Before rendering, query variation counts with:

```ts
const variationCounts = await prisma.productReview.groupBy({
  by: ["parentSku"],
  where: {
    projectId: currentProject.id,
    relationType: "variation",
    parentSku: { not: null }
  },
  _count: { _all: true }
});
```

Map `_count._all` to `variationCount` for each result without adding a
self-relation to `ProductReview`.

Remove `PricingCompetitorSetQueue` from the bottom of the pricing page. Its
query and `toCompetitorSummary` mapping remain because the workspace consumes
the same data. Its editing capability is reached from `Ver concorrentes`; do
not delete the queue component because other flows/tests may still use it.

Keep the Shopee branch byte-for-byte equivalent except for type adjustments
required by Prisma fields.

- [ ] **Step 5: Verify focused test files**

Run:

```bash
npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table.test.ts tests/pricing-approval-route.test.ts tests/pricing-category-route.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add components/BlingPricePublisher.tsx components/pricing/PricingWorkspace.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): fixar publicação e remover fluxo vertical"
```

---

### Task 8: Full verification and deployment authorization gate

**Files:**
- No source files; this task verifies the integrated deliverable.

**Interfaces:**
- No new runtime interface.

- [ ] **Step 1: Run complete automated verification**

Run:

```bash
npm test
npm run build
git diff --check
```

Expected: zero failed tests, build exit `0`, no whitespace errors.

- [ ] **Step 2: Inspect migration status locally/read-only**

Run:

```bash
npx prisma migrate status
```

Record the new migration as pending if production authorization has not yet
been granted. Do not run `migrate deploy` without explicit authorization.

- [ ] **Step 3: Run visible Chrome validation before production**

Use a non-headless browser and a reduced fixture/project:

1. generate a bulk ML run without competitors;
2. inspect one confirmed-listing product;
3. inspect one suggested-category product;
4. verify approval blocked, confirm category and observe four-scenario recalc;
5. edit price;
6. alternate Clássico/Premium;
7. alternate buyer-paid/free shipping;
8. verify received value, profit and margin change;
9. approve, move next/previous and confirm state persistence;
10. select approval and open Bling preview;
11. verify parent/variations share price and promotional is zero;
12. switch to Shopee and verify no regression.

Do not confirm a real Bling push unless the user explicitly authorizes that
external mutation for this validation.

- [ ] **Step 4: Request final review before push/deploy**

Show:

```bash
git log --oneline --max-count=10
git status --short
```

Only push and deploy after the user's requested integration path is confirmed.
