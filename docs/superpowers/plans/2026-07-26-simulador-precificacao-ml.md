# Simulador de Precificacao Mercado Livre por Cenario Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir a captura de concorrentes e entregar uma simulacao por SKU que compare Classico e Premium com custo oficial discriminado, recebivel e lucro liquido.

**Architecture:** O callback da extensao passa a encerrar uma captura valida no mesmo fluxo que criou as selecoes. O motor recebe um contexto logistico por produto e produz dois `PricingListingScenario` por resultado; uma camada de view calcula apenas apresentacao, sem repetir a formula. A interface mostra um resumo do cenario escolhido e abre um comparador de custos Classico/Premium, mantendo concorrentes como referencia externa ao calculo.

**Tech Stack:** Next.js 15 App Router, Prisma 5/PostgreSQL, React 19, TypeScript, Mercado Livre Listing Prices and Shipping APIs, Vitest, Playwright.

## Global Constraints

- Nao usar tabela fixa como fonte final de frete; cotacoes sem contexto suficiente sao `nao_confirmadas`.
- Lucro liquido subtrai custo, comissao ML, tarifa fixa, frete do vendedor, imposto e taxas extras.
- Selecionar concorrentes com preco valido torna a cotacao utilizavel sem refresh adicional.
- Concorrentes influenciam somente a comparacao de mercado, nunca a formula de preco.
- Cenarios Classico (`gold_special`) e Premium (`gold_pro`) devem ser calculados para cada produto.
- Nao publicar ou alterar anuncios do Mercado Livre.
- Nenhum valor desconhecido pode aparecer como `R$ 0,00`.

---

## File Structure

- Modify: `lib/pricing-competitor-set.ts` - finalizar fluxo de selecao com capturas elegiveis e inativar selecoes removidas.
- Modify: `app/api/products/[id]/ml-competitors/browser-select/route.ts` - passar `flowId` para o upsert e devolver cobertura ativa.
- Modify: `components/PricingCompetitorSetPanel.tsx` - rotulos de captura inicial e de recotacao posterior.
- Create: `prisma/migrations/20260726120000_add_pricing_listing_scenarios/migration.sql` - tabelas/colunas de cenarios e escolha por produto.
- Modify: `prisma/schema.prisma` - modelos `PricingListingScenario` e preferencia de anuncio do produto.
- Create: `lib/ml-pricing-scenarios.ts` - cotacao oficial, convergencia e estados de confianca.
- Modify: `lib/pricing-engine.ts` - produzir os dois cenarios e espelhar o escolhido nos campos legados.
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts` - persistir snapshots, escolher contexto logistico e manter compatibilidade.
- Create: `app/api/products/[id]/pricing-listing-type/route.ts` - persistir a escolha Classico/Premium com autorizacao de projeto.
- Create: `components/PricingScenarioComparison.tsx` - detalhe dos dois cenarios e escolha segmentada.
- Modify: `components/PricingDecisionTable.tsx` - resumo inequívoco e integracao do comparador.
- Modify: `app/precificacao/page.tsx` - fornecer cenarios ao detalhe e mover cobertura de concorrentes antes da acao de gerar.
- Create: `tests/pricing-listing-scenarios.test.ts`, `tests/ml-competitor-selection-capture.test.ts`, `tests/pricing-listing-type-route.test.ts` - regressao dos novos contratos.

### Task 1: Tornar a captura inicial de concorrentes elegivel

**Files:**
- Modify: `lib/pricing-competitor-set.ts`
- Modify: `app/api/products/[id]/ml-competitors/browser-select/route.ts`
- Modify: `components/PricingCompetitorSetPanel.tsx`
- Create: `tests/ml-competitor-selection-capture.test.ts`

**Interfaces:**
- Consumes: callback `{ flowId, selections }`, onde cada selecao normalizada pode conter `price`.
- Produces: `upsertCuratedCompetitorSelections({ rootProductId, actor, flowId, selections })`, com conjunto `active` somente se houver preco valido.

- [ ] **Step 1: Write the failing test**

```ts
it("ativa a selecao inicial com o preco enviado pela extensao", async () => {
  await upsertCuratedCompetitorSelections({ rootProductId: "p1", actor, flowId: "flow-1", selections: [pricedSelection] });

  expect(setUpdate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ status: "active", refreshFlowId: "flow-1", refreshExpectedCount: 1, refreshCompletedCount: 1 })
  }));
  expect(selectionUpsert).toHaveBeenCalledWith(expect.objectContaining({
    create: expect.objectContaining({ lastCapturedPrice: 42.9, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-1" })
  }));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/ml-competitor-selection-capture.test.ts`

Expected: FAIL because the upsert input has no `flowId` and a selection is stored as `captured`/`needs_review`.

- [ ] **Step 3: Write minimal implementation**

Extend `UpsertCompetitorSelectionsInput` with `flowId`. In one transaction, upsert selected items with status `updated` only when `price > 0`, assign `lastRefreshFlowId: flowId`, deactivate active rows absent from the submitted ID set, then set the competitor set to `active` with completed/expected counts equal to valid captures. With zero valid captures, set `needs_review` and clear `refreshFlowId`.

Pass `body.flowId` from `browser-select`. Change the panel label from `Atualizar precos` to `Atualizar cotacoes`, and render `Cotacoes capturadas ao vincular` when `hasSuccessfulRefresh` is true.

- [ ] **Step 4: Run tests to verify it passes**

Run: `npx vitest run tests/ml-competitor-selection-capture.test.ts tests/ml-competitor-browser-select-route.test.ts tests/pricing-competitor-set.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/pricing-competitor-set.ts app/api/products/[id]/ml-competitors/browser-select/route.ts components/PricingCompetitorSetPanel.tsx tests/ml-competitor-selection-capture.test.ts
git commit -m "fix(precificacao): usar preco na selecao de concorrentes"
```

### Task 2: Persistir cenarios e escolha por produto

**Files:**
- Create: `prisma/migrations/20260726120000_add_pricing_listing_scenarios/migration.sql`
- Modify: `prisma/schema.prisma`
- Create: `tests/pricing-listing-type-route.test.ts`
- Create: `app/api/products/[id]/pricing-listing-type/route.ts`

**Interfaces:**
- Produces model `PricingListingScenario` with `pricingProductResultId`, `listingTypeId`, `suggestedPrice`, cost breakdown, `netReceivable`, `netProfit`, `netMarginPercent`, logistics/free-shipping state and confidence.
- Produces `ProductReview.pricingListingTypeId` to store `gold_special` or `gold_pro`.
- Produces `PATCH /api/products/:id/pricing-listing-type` body `{ listingTypeId: "gold_special" | "gold_pro" }`.

- [ ] **Step 1: Write the failing test**

```ts
it("aceita salvar somente Classico ou Premium para produto acessivel", async () => {
  const response = await PATCH(request({ listingTypeId: "gold_pro" }), context);
  expect(response.status).toBe(200);
  expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { pricingListingTypeId: "gold_pro" } });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-listing-type-route.test.ts`

Expected: FAIL because route/model field do not exist.

- [ ] **Step 3: Write minimal implementation and migration**

Create SQL with `ALTER TABLE "ProductReview" ADD COLUMN "pricingListingTypeId" TEXT;` and a `PricingListingScenario` table with a unique `(pricingProductResultId, listingTypeId)` key and cascade foreign key. Include nullable numeric columns `marketplaceFeePercent`, `marketplaceFeeAmount`, `fixedFeeAmount`, `shippingCostAmount`, `taxAmount`, `extraFeeAmount`, `netReceivable`, `netProfit`, `netMarginPercent`; non-null strings `listingTypeId`, `quoteConfidence`; nullable strings `logisticType`, `shippingMode`, `buyerShippingStatus`, `missingContext`.

Add Prisma relations. Implement the authenticated route by loading the product/project, checking `canAccessProject`, rejecting all IDs other than `gold_special` and `gold_pro`, and updating the preference.

- [ ] **Step 4: Run tests and Prisma validation**

Run: `npx prisma generate && npx vitest run tests/pricing-listing-type-route.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260726120000_add_pricing_listing_scenarios/migration.sql app/api/products/[id]/pricing-listing-type/route.ts tests/pricing-listing-type-route.test.ts
git commit -m "feat(precificacao): persistir cenarios de anuncio"
```

### Task 3: Cotar Classico e Premium com contexto oficial

**Files:**
- Create: `lib/ml-pricing-scenarios.ts`
- Modify: `lib/pricing-engine.ts`
- Create: `tests/pricing-listing-scenarios.test.ts`

**Interfaces:**
- Consumes `PricingScenarioInput { cost, categoryId, productWeightG, dimensionsCm, taxPercent, extraFixedFee, extraPercent, desiredMarginPercent, logisticType, shippingMode, buyerFreeShipping, mlUserId }`.
- Produces `quotePricingScenarios(input): Promise<PricingListingScenarioQuote[]>`, always containing `gold_special` and `gold_pro`.

- [ ] **Step 1: Write the failing test**

```ts
it("separa recebivel e lucro liquido para cada tipo de anuncio", async () => {
  mockMeliQuote("gold_special", { percentageFee: 12, fixedFee: 6, sellerShipping: 15 });
  mockMeliQuote("gold_pro", { percentageFee: 18, fixedFee: 6, sellerShipping: 15 });

  const scenarios = await quotePricingScenarios(baseInput);
  expect(scenarios.map((item) => item.listingTypeId)).toEqual(["gold_special", "gold_pro"]);
  expect(scenarios[1].netMarginPercent).toBeLessThan(scenarios[0].netMarginPercent);
  expect(scenarios[0].netProfit).toBeCloseTo(scenarios[0].netReceivable - scenarios[0].taxAmount - scenarios[0].extraFeeAmount - baseInput.cost, 2);
});

it("marca a cotacao como nao confirmada se faltar contexto de frete", async () => {
  const scenarios = await quotePricingScenarios(Object.assign({}, baseInput, { productWeightG: null }));
  expect(scenarios.every((item) => item.quoteConfidence === "incomplete")).toBe(true);
  expect(scenarios[0].suggestedPrice).toBeNull();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-listing-scenarios.test.ts`

Expected: FAIL because the scenario module does not exist.

- [ ] **Step 3: Write minimal implementation**

Implement `quotePricingScenarios` as the only location that calls the ML fee/shipping APIs. For each listing type, calculate chargeable weight as max(real, cubic), request `listing_prices` with category/price/listing type and available logistics context, request seller shipping quote with `item_price`, `listing_type_id`, `logistic_type`, `shipping_mode`, integer gram dimensions/weight and `free_shipping`. Recompute price up to four times until difference is below R$0.01. Derive tax/extra amounts from the final price and never use a hard-coded shipping table when an official quote is unavailable.

Return `quoteConfidence: "official"` only with valid fee and shipping quote; otherwise return `incomplete`, `suggestedPrice: null`, and a specific `missingContext` list. Adapt `calculatePricingForRow` to attach `scenarios`; select `ProductReview.pricingListingTypeId` or Classico as the compatibility default, and copy only that selected scenario into existing result fields.

- [ ] **Step 4: Run tests to verify it passes**

Run: `npx vitest run tests/pricing-listing-scenarios.test.ts tests/pricing-engine-catalog-resolution.test.ts tests/generate-ml-prices-route-engine-integration.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/ml-pricing-scenarios.ts lib/pricing-engine.ts tests/pricing-listing-scenarios.test.ts
git commit -m "feat(precificacao): simular classico e premium"
```

### Task 4: Persistir cenarios em cada rodada e exigir contexto explicito

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Modify: `components/MlPricingPanel.tsx`
- Modify: `tests/generate-ml-prices-route.test.ts`
- Modify: `tests/generate-ml-prices-route-engine-integration.test.ts`

**Interfaces:**
- Consumes quotes from `calculatePricingForRow` and configuration `{ marginPercent, taxPercent, logisticType, shippingMode, buyerFreeShipping }`.
- Produces nested `pricingProductResult.create({ data: { scenarios: { create: scenarioRows } } })` and uses the per-product preference as selected type.

- [ ] **Step 1: Write the failing test**

```ts
it("persiste os dois cenarios e espelha apenas o escolhido no resultado legado", async () => {
  await POST(projectRequest({ logisticType: "drop_off", shippingMode: "me2", buyerFreeShipping: true }), context);
  const data = pricingProductResultCreate.mock.calls[0][0].data;
  expect(data.scenarios.create).toHaveLength(2);
  expect(data.scenarios.create.map((scenario: any) => scenario.listingTypeId)).toEqual(["gold_special", "gold_pro"]);
  expect(data.listingTypeId).toBe("gold_pro");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts`

Expected: FAIL because no `scenarios.create` relation is persisted.

- [ ] **Step 3: Write minimal implementation**

Extend `MlPricingPanel` with logistics/mode/free-shipping controls and an explicit missing-data warning. Extend product loading to include dimensions and `pricingListingTypeId`; pass this context into the engine. Persist every returned scenario, including incomplete status/reason. Set the old one-scenario fields only from the selected scenario so exports stay compatible. The response counts incomplete products separately from hard failures.

- [ ] **Step 4: Run tests to verify it passes**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts tests/pricing-listing-scenarios.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/[id]/generate-ml-prices/route.ts components/MlPricingPanel.tsx tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts
git commit -m "feat(precificacao): salvar cotacoes por cenario"
```

### Task 5: Comparador visual e cobertura antes da precificacao

**Files:**
- Create: `components/PricingScenarioComparison.tsx`
- Modify: `components/PricingDecisionTable.tsx`
- Modify: `components/PricingCompetitorSetQueue.tsx`
- Modify: `components/PricingCompetitorSetPanel.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `tests/pricing-decision-table.test.ts`

**Interfaces:**
- Consumes `PricingProductResult.scenarios`, `productReviewId`, scenario preference route and competitor coverage status.
- Produces a visible row summary and `<PricingScenarioComparison resultId productId scenarios selectedListingTypeId />` in the expanded detail.

- [ ] **Step 1: Write the failing test**

```ts
it("prioriza cobertura de concorrentes e expoe custo, recebivel e lucro no resumo", () => {
  const source = readFileSync(path.join(process.cwd(), "components/PricingDecisionTable.tsx"), "utf8");
  expect(source).toContain("Recebivel apos ML");
  expect(source).toContain("Lucro liquido");
  expect(source).toContain("PricingScenarioComparison");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-decision-table.test.ts`

Expected: FAIL because the current table shows only one derived profit and has no scenario comparison.

- [ ] **Step 3: Write minimal implementation**

Render a compact coverage band before rules when any product lacks an eligible capture, then render decision rows with cost, selected type, selling price, buyer shipping status, receivable after ML, net profit/margin and market reference. In the expanded detail, place Classic and Premium side by side on desktop and vertically on mobile; every scenario lists fee R$/%, fixed fee, seller shipping, tax, extra fee, receivable, net profit and margin. Show margin/profit delta and a segmented control that calls the preference PATCH route. `Nao confirmado` replaces missing monetary values.

- [ ] **Step 4: Run focused tests and visible browser check**

Run: `npx vitest run tests/pricing-decision-table.test.ts tests/pricing-competitor-set-queue.test.ts`

Then open `/precificacao` with headed Playwright at `1440x1000` and `390x844`. Confirm a linked competitor has no mandatory refresh action; confirm one expanded row exposes both scenarios, each cost component, buyer shipping status, receivable, profit and selection control without overlap.

- [ ] **Step 5: Commit**

```bash
git add components/PricingScenarioComparison.tsx components/PricingDecisionTable.tsx components/PricingCompetitorSetQueue.tsx components/PricingCompetitorSetPanel.tsx app/precificacao/page.tsx tests/pricing-decision-table.test.ts
git commit -m "feat(precificacao): comparar cenarios de anuncio"
```

### Task 6: Migration, full verification and deployment

**Files:**
- Modify only when tests or visual verification identify a concrete defect in Tasks 1-5.

- [ ] **Step 1: Apply migration to the configured database**

Run: `npx prisma migrate deploy && npx prisma migrate status`

Expected: the new migration is applied and the database is up to date.

- [ ] **Step 2: Run full verification**

Run: `npm test && npm run build`

Expected: all Vitest files pass and Next.js production build exits 0.

- [ ] **Step 3: Verify deployed interaction visibly**

Use headed Playwright against the deployed site. Select one competitor with a visible price, save, return to Precificacao and verify it immediately enters the market count/median. Generate a round with logistics context, open the product and compare both types.

- [ ] **Step 4: Commit and push**

```bash
git add app components lib prisma tests docs/superpowers/plans/2026-07-26-simulador-precificacao-ml.md
git commit -m "feat(precificacao): calcular cenarios ML precisos"
git push origin main
```

## Self-Review

- Spec coverage: Task 1 removes the redundant refresh; Tasks 2-4 implement persistence and official dual scenario calculation; Task 5 exposes the complete comparison and onboarding order; Task 6 migrates, verifies and deploys.
- Placeholder scan: tasks name concrete files, interfaces, test commands and behavior; no deferred implementation marker is used.
- Type consistency: `PricingListingScenarioQuote` from Task 3 is persisted in Task 4 and consumed by Task 5; selected type IDs remain `gold_special`/`gold_pro` throughout.
