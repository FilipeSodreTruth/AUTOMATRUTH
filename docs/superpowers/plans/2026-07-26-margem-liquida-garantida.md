# Margem líquida garantida Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Garantir que todo preço recomendado do Mercado Livre alcance a margem líquida escolhida depois de todos os custos.

**Architecture:** O módulo de cenários será a fonte única do piso de preço, pois usa a cotação atual de comissão e a tabela de Envios. A rota do projeto persistirá somente o cenário validado; o motor legado continuará fornecendo categoria, concorrentes e contexto.

**Tech Stack:** TypeScript, Next.js 15, Prisma, Vitest, API Mercado Livre.

## Global Constraints

- Margem alvo é `(preço - comissão ML - Envios ML - custo - imposto - taxas extras) / preço * 100`.
- Nenhum preço recomendado ou salvo pode ficar abaixo de `desiredMarginPercent` após arredondamento em centavos.
- Sem comissão ou Envios cotáveis, não salvar preço recomendado; informar o contexto incompleto.
- Um preço digitado manualmente no simulador pode ficar abaixo da meta, mas nunca vira recomendação salva.

---

### Task 1: Fechar o cálculo de piso com a cotação efetiva

**Files:**
- Modify: `lib/ml-pricing-scenarios.ts:43-121`
- Test: `tests/ml-pricing-scenarios.test.ts`

**Interfaces:**
- Consumes: `quoteMlPricingScenario`, `calculateScenarioFromQuote` e `calculateMlPricingScenario(input)`.
- Produces: `calculateMlPricingScenario(input): Promise<CalculatedMlPricingScenario>` com `suggestedPrice` nulo quando a margem não puder ser garantida.

- [ ] **Step 1: Write the failing test**

```ts
it("eleva o preço até a margem líquida quando frete e comissão tornam o preço inicial deficitário", async () => {
  meliFetchCached.mockImplementation(async (_path, options) => ({
    ok: true, status: 200,
    body: [{ listing_type_id: "gold_special", sale_fee_amount: Number((Number(options.query.price) * 0.12).toFixed(2)), sale_fee_details: { percentage_fee: 12, fixed_fee: 0 } }]
  }));
  const scenario = await calculateMlPricingScenario({
    categoryId: "MLB123", listingTypeId: "gold_special", initialPrice: 14.51,
    cost: 6.96, desiredMarginPercent: 10, taxPercent: 0, extraPercent: 0, extraFixedFee: 0,
    freeShippingPreference: "automatic", dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 },
    logistics: { mode: "me2", logisticType: "drop_off" }
  });
  expect(scenario.suggestedPrice).toBeGreaterThan(14.51);
  expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(10);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/ml-pricing-scenarios.test.ts`

Expected: FAIL before a correct final recotação if a recommendation remains below 10%.

- [ ] **Step 3: Write minimal implementation**

```ts
function reachesDesiredMargin(scenario: CalculatedMlPricingScenario, desiredMarginPercent: number) {
  return scenario.netMarginPercent !== null && scenario.netMarginPercent >= desiredMarginPercent;
}
```

Use this check after every final quote. If false, calculate the next price from the quote's variable fee rate and fixed costs, recotando it. Return `suggestedPrice: null`, `quoteConfidence: "partial"` and a margin error if the bounded loop cannot reach the target.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/ml-pricing-scenarios.test.ts`

Expected: PASS; the suggestion is above R$ 14,51 and margin is at least 10%.

- [ ] **Step 5: Commit**

```bash
git add lib/ml-pricing-scenarios.ts tests/ml-pricing-scenarios.test.ts
git commit -m "fix(pricing): garantir margem liquida no piso"
```

### Task 2: Persistir apenas o cenário garantido na rodada por projeto

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts:130-214`
- Test: `tests/generate-ml-prices-route.test.ts`

**Interfaces:**
- Consumes: `calculateMlPricingScenario` retornando `suggestedPrice`, `netMarginPercent`, `quoteConfidence` e `missingContext`.
- Produces: `PricingProductResult` cujo preço principal e cenário configurado têm a mesma cotação e margem validada.

- [ ] **Step 1: Write the failing test**

```ts
it("não persiste preço principal quando o cenário configurado não garante a margem", async () => {
  mockScenario("gold_special", null, "não foi possível atingir a margem alvo com as tarifas calculadas");
  mockScenario("gold_pro", null, "não foi possível atingir a margem alvo com as tarifas calculadas");
  await POST(req({ marginPercent: 20 }), { params: Promise.resolve({ id: "proj1" }) });
  expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ suggestedPrice: null, status: "error" })
  }));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/generate-ml-prices-route.test.ts`

Expected: FAIL because the route does not yet declare the unavailable scenario contract in its mocks.

- [ ] **Step 3: Write minimal implementation**

```ts
const persistedResult = selectedScenario?.suggestedPrice != null
  ? { ...result, suggestedPrice: selectedScenario.suggestedPrice }
  : { ...result, suggestedPrice: null, error: selectedScenario?.missingContext ?? result.error, status: "error" as const };
```

Copy commission, fixed fee, Envios and buyer-shipping fields only from the selected valid scenario. Keep `ProductReview.mlSuggestedPrice` null when no guaranteed suggestion exists.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/generate-ml-prices-route.test.ts`

Expected: PASS; an unavailable floor is not counted as priced and does not mirror an incorrect price.

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/[id]/generate-ml-prices/route.ts tests/generate-ml-prices-route.test.ts
git commit -m "fix(pricing): bloquear persistencia abaixo da margem"
```

### Task 3: Validar o contrato completo

**Files:**
- Test: `tests/ml-pricing-scenarios.test.ts`
- Test: `tests/generate-ml-prices-route.test.ts`

**Interfaces:**
- Consumes: os contratos produzidos nas Tasks 1 e 2.
- Produces: regressões para preço garantido e preço bloqueado quando a cotação não permite garantia.

- [ ] **Step 1: Write the failing test**

```ts
it("inclui imposto e taxa extra ao validar a margem alvo", async () => {
  const scenario = await calculateMlPricingScenario({
    categoryId: "MLB123", listingTypeId: "gold_special", initialPrice: 100, cost: 50,
    desiredMarginPercent: 20, taxPercent: 6, extraPercent: 2, extraFixedFee: 3,
    freeShippingPreference: "automatic", dimensions: { heightCm: 1, widthCm: 2, lengthCm: 3, weightG: 500 },
    logistics: { mode: "me2", logisticType: "drop_off" }
  });
  expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(20);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/ml-pricing-scenarios.test.ts tests/generate-ml-prices-route.test.ts`

Expected: FAIL if a final price ignores commission, Envios, taxes or extra fees.

- [ ] **Step 3: Write minimal implementation**

```ts
const netProfit = roundMoney(price - quote.saleFeeAmount - quote.shippingCostAmount - input.cost - taxAmount - extraFeeAmount);
const netMarginPercent = roundMoney(netProfit / price * 100);
```

Validate the final persistence against these same quote metrics, never reconstructed values from the legacy engine.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/ml-pricing-scenarios.test.ts tests/generate-ml-prices-route.test.ts && npm test`

Expected: PASS; every Vitest suite passes.

- [ ] **Step 5: Commit**

```bash
git add tests/ml-pricing-scenarios.test.ts tests/generate-ml-prices-route.test.ts
git commit -m "test(pricing): cobrir margem liquida garantida"
```
