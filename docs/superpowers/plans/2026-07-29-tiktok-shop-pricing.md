# Precificação TikTok Shop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar o TikTok Shop como terceiro marketplace de precificação no AutomaTruth, com fórmula de comissão + taxa de envio calculada localmente (sem API externa), seguindo a mesma arquitetura já usada pela Shopee.

**Architecture:** TikTok Shop não expõe cotação oficial de comissão/frete via API (confirmado por pesquisa em 29/07/2026 — nem a API oficial do TikTok Shop Partner Center nem o Bling expõem isso). Por isso a precificação usa uma fórmula pura e determinística (`lib/tiktok-pricing.ts`), no mesmo molde de `lib/shopee-pricing.ts` — não a arquitetura de cotação ao vivo do Mercado Livre. Reaproveita a infraestrutura de aprovação/publicação já genérica (`lib/marketplace-pricing.ts`, `lib/bling-price-publish.ts`, `components/BlingPricePublisher.tsx`), estendendo os poucos pontos que hoje restringem o valor de `marketplace` a `"mercado_livre" | "shopee"`.

**Tech Stack:** Next.js 15 (App Router), Prisma/Postgres, TypeScript, Vitest, React (client components).

## Global Constraints

- Comissão TikTok Shop Brasil (vigente desde 15/07/2026, fonte oficial Seller Center): preço do item < R$50,00 → 10% + R$4,00 fixo; preço do item ≥ R$50,00 → 6% + R$6,00 fixo. Sem variação por categoria (não confirmada oficialmente) nem por CNPJ/CPF (só CNPJ é aceito para vender).
- Taxa de serviço de envio: 6% sobre o preço do item, com teto de R$50,00, **sempre aplicada** (decisão do usuário — equivalente ao frete fixo já usado pela Shopee).
- Custo residual de frete (parte não coberta pelo subsídio da plataforma, sem fórmula pública) **fora de escopo** — não modelar.
- Promoção "comissão zero por 60 dias para vendedor novo" **fora de escopo** — não criar toggle nem lógica.
- Todo valor monetário é tratado em **centavos inteiros** (nunca float), seguindo o padrão já estabelecido em `lib/shopee-pricing.ts` e `lib/marketplace-pricing.ts`.
- TikTok Shop não tem conceito de "tipo de vendedor" (`sellerType`) — não replicar esse campo da Shopee.
- Nenhuma migration de schema Prisma é necessária: `PricingRun.marketplace`, `ProjectMarketplaceConfig.marketplace` e `MarketplacePriceApproval.marketplace` já são `String` genérico.

---

## File Structure

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `lib/tiktok-pricing.ts` | Criar | Fórmula pura: comissão por faixa + taxa de envio 6%/teto R$50, cálculo de cenário e busca de preço mínimo por margem alvo. |
| `tests/tiktok-pricing.test.ts` | Criar | Testes da fórmula pura. |
| `app/api/projects/[id]/generate-tiktok-prices/route.ts` | Criar | Geração de precificação em lote (mesmo padrão de `generate-shopee-prices/route.ts`, incluindo "custo ausente vira erro, não some"). |
| `tests/generate-tiktok-prices-route.test.ts` | Criar | Testes da rota de geração em lote. |
| `lib/marketplace-pricing.ts` | Modificar | Ampliar o tipo `Marketplace` e as funções `parseMarketplace`, `resolveApprovalScenario`, `readCurrentPolicyVersion`, `calculation` para aceitar `"tiktok"`. |
| `tests/pricing-approval-route.test.ts` | Modificar | Adicionar cobertura de aprovação para `marketplace: "tiktok"`. |
| `app/api/pricing/approvals/route.ts` | Modificar | Aceitar `"tiktok"` em `readApprovalMarketplace` e no branch de aprovação (mesmo caminho simples que a Shopee usa). |
| `app/api/projects/[id]/marketplace-config/[marketplace]/route.ts` | Modificar | Adicionar `"tiktok"` ao `Set` de marketplaces válidos. |
| `tests/marketplace-config-route.test.ts` | Modificar | Cobrir `PUT .../marketplace-config/tiktok`. |
| `components/TikTokPricingTable.tsx` | Criar | Tabela flat de revisão/aprovação (mesmo padrão de `ShopeePricingTable.tsx`, sem o conceito de `sellerType`). |
| `components/TikTokPricingPanel.tsx` | Criar | Painel de regras da rodada + botão "Gerar precificação TikTok Shop" (mesmo padrão de `ShopeePricingPanel.tsx`, sem seletor de tipo de vendedor). |
| `components/PricingMarketplaceTabs.tsx` | Modificar | Adicionar aba "TikTok Shop". |
| `app/precificacao/page.tsx` | Modificar | Buscar/renderizar a 3ª aba (painel + tabela + resumo). |

**Não precisam de nenhuma alteração** (confirmado lendo o código): `lib/bling-price-publish.ts`, `lib/bling-product-stores.ts`, `components/BlingPricePublisher.tsx`, `app/api/pricing/results/[id]/cost/route.ts` — já são genéricos por `marketplace: string`/tipo `Marketplace` e vão funcionar assim que o tipo for ampliado.

---

### Task 1: `lib/tiktok-pricing.ts` — fórmula de comissão e taxa de envio

**Files:**
- Create: `lib/tiktok-pricing.ts`
- Test: `tests/tiktok-pricing.test.ts`

**Interfaces:**
- Consumes: `roundBasisPointsAmount`, `calculateMarginBps`, `assertNonNegativeCents`, `assertNonNegativeBasisPoints`, `assertSafeInteger`, `MAX_MARKETPLACE_PRICE_CENTS`, `BASIS_POINTS_SCALE` — **não** importar de `lib/marketplace-pricing.ts`; definir cópias locais neste arquivo, no mesmo padrão que `lib/shopee-pricing.ts` já faz (o projeto não compartilha esses helpers entre módulos de marketplace).
- Produces (usado pelas Tasks 2, 3, 6):
  - `TIKTOK_POLICY_VERSION: "tiktok-br-2026-07"`
  - `export type TikTokScenarioInput = { priceCents: number; costCents: number; taxBps?: number; extraPercentBps?: number; extraFixedCents?: number }`
  - `export type TikTokTargetInput = Omit<TikTokScenarioInput, "priceCents"> & { desiredMarginBps: number; minimumPriceCents?: number }`
  - `export type TikTokFeeBreakdown = { percentBps: number; percentFeeCents: number; fixedFeeCents: number; totalFeeCents: number }`
  - `export type TikTokScenario = { priceCents: number; costCents: number; fees: TikTokFeeBreakdown; shippingServiceFeeCents: number; taxCents: number; extraPercentCents: number; extraFixedCents: number; totalDeductionsCents: number; netReceivableCents: number; profitCents: number; marginBps: number; policyVersion: typeof TIKTOK_POLICY_VERSION }`
  - `export function calculateTikTokFees(input: { priceCents: number }): TikTokFeeBreakdown`
  - `export function evaluateTikTokPrice(input: TikTokScenarioInput): TikTokScenario`
  - `export function findMinimumTikTokPrice(input: TikTokTargetInput): TikTokScenario`

- [ ] **Step 1: Escrever o arquivo de teste com os casos de comissão por faixa (falhando)**

Crie `tests/tiktok-pricing.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice
} from "@/lib/tiktok-pricing";

describe("comissao TikTok Shop 2026", () => {
  it.each([
    { priceCents: 3_000, percentBps: 1_000, percentFeeCents: 300, fixedFeeCents: 400, totalFeeCents: 700 },
    { priceCents: 4_999, percentBps: 1_000, percentFeeCents: 500, fixedFeeCents: 400, totalFeeCents: 900 },
    { priceCents: 5_000, percentBps: 600, percentFeeCents: 300, fixedFeeCents: 600, totalFeeCents: 900 },
    { priceCents: 8_000, percentBps: 600, percentFeeCents: 480, fixedFeeCents: 600, totalFeeCents: 1_080 }
  ])(
    "priceCents=$priceCents -> percentBps=$percentBps fixedFeeCents=$fixedFeeCents",
    ({ priceCents, percentBps, percentFeeCents, fixedFeeCents, totalFeeCents }) => {
      expect(calculateTikTokFees({ priceCents })).toEqual({
        percentBps,
        percentFeeCents,
        fixedFeeCents,
        totalFeeCents
      });
    }
  );
});
```

- [ ] **Step 2: Rodar o teste pra confirmar que falha (módulo não existe)**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: FAIL com erro de import (`Cannot find module '@/lib/tiktok-pricing'` ou similar).

- [ ] **Step 3: Criar `lib/tiktok-pricing.ts` com `calculateTikTokFees`**

```ts
export const TIKTOK_POLICY_VERSION = "tiktok-br-2026-07";
const BASIS_POINTS_SCALE = 10_000;
const MAX_MARKETPLACE_PRICE_CENTS = 100_000_000;

// Vigente desde 15/07/2026 (Seller Center TikTok Shop BR, "Tarifa de
// Comissao da Plataforma"): abaixo de R$50 a comissao e mais alta (10%+R$4),
// a partir de R$50 cai pra 6%+R$6. Sem variacao por categoria confirmada.
const COMMISSION_THRESHOLD_CENTS = 5_000;
const LOW_PRICE_PERCENT_BPS = 1_000;
const LOW_PRICE_FIXED_FEE_CENTS = 400;
const HIGH_PRICE_PERCENT_BPS = 600;
const HIGH_PRICE_FIXED_FEE_CENTS = 600;

// Taxa de servico de envio (Programa de Frete Gratis, adesao automatica
// pra vendedor novo): 6% sobre o preco do item, teto de R$50/item. Decisao
// de produto: sempre aplicada (ver Global Constraints do plano).
const SHIPPING_SERVICE_FEE_BPS = 600;
const SHIPPING_SERVICE_FEE_CAP_CENTS = 5_000;

export type TikTokFeeInput = { priceCents: number };

export type TikTokFeeBreakdown = {
  percentBps: number;
  percentFeeCents: number;
  fixedFeeCents: number;
  totalFeeCents: number;
};

export type TikTokScenarioInput = {
  priceCents: number;
  costCents: number;
  taxBps?: number;
  extraPercentBps?: number;
  extraFixedCents?: number;
};

export type TikTokTargetInput = Omit<TikTokScenarioInput, "priceCents"> & {
  desiredMarginBps: number;
  minimumPriceCents?: number;
};

export type TikTokScenario = {
  priceCents: number;
  costCents: number;
  fees: TikTokFeeBreakdown;
  shippingServiceFeeCents: number;
  taxCents: number;
  extraPercentCents: number;
  extraFixedCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  policyVersion: typeof TIKTOK_POLICY_VERSION;
};

const SEARCH_BANDS = [
  { minimum: 1, maximum: COMMISSION_THRESHOLD_CENTS - 1 },
  { minimum: COMMISSION_THRESHOLD_CENTS, maximum: MAX_MARKETPLACE_PRICE_CENTS }
] as const;

export function calculateTikTokFees(input: TikTokFeeInput): TikTokFeeBreakdown {
  assertPositivePrice(input.priceCents);
  const percentBps = input.priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_PERCENT_BPS
    : HIGH_PRICE_PERCENT_BPS;
  const fixedFeeCents = input.priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_FIXED_FEE_CENTS
    : HIGH_PRICE_FIXED_FEE_CENTS;
  const percentFeeCents = roundBasisPointsAmount(input.priceCents, percentBps);

  return {
    percentBps,
    percentFeeCents,
    fixedFeeCents,
    totalFeeCents: percentFeeCents + fixedFeeCents
  };
}

function calculateShippingServiceFeeCents(priceCents: number): number {
  const raw = roundBasisPointsAmount(priceCents, SHIPPING_SERVICE_FEE_BPS);
  return Math.min(raw, SHIPPING_SERVICE_FEE_CAP_CENTS);
}

function assertPositivePrice(priceCents: number): void {
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  if (priceCents > MAX_MARKETPLACE_PRICE_CENTS) {
    throw new RangeError(
      `priceCents não pode exceder ${MAX_MARKETPLACE_PRICE_CENTS}`
    );
  }
}

function assertSafeInteger(value: number, fieldName: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${fieldName} deve ser um inteiro seguro`);
  }
}

function assertNonNegativeCents(value: number, fieldName: string): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function assertNonNegativeBasisPoints(value: number, fieldName: string): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function roundBasisPointsAmount(amountCents: number, basisPoints: number): number {
  assertNonNegativeCents(amountCents, "amountCents");
  assertNonNegativeBasisPoints(basisPoints, "basisPoints");
  return Math.round(amountCents * basisPoints / BASIS_POINTS_SCALE);
}

function calculateMarginBps(profitCents: number, priceCents: number): number {
  assertSafeInteger(profitCents, "profitCents");
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  return Math.round(profitCents * BASIS_POINTS_SCALE / priceCents);
}
```

- [ ] **Step 4: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: PASS (4 casos de `calculateTikTokFees`).

- [ ] **Step 5: Commit**

```bash
git add lib/tiktok-pricing.ts tests/tiktok-pricing.test.ts
git commit -m "feat(pricing): comissao TikTok Shop por faixa de preco"
```

- [ ] **Step 6: Adicionar teste de `evaluateTikTokPrice` (falhando)**

Adicione ao final de `tests/tiktok-pricing.test.ts`:

```ts
describe("evaluateTikTokPrice", () => {
  it("preco R$80, custo R$30, sem imposto/encargo extra", () => {
    const scenario = evaluateTikTokPrice({ priceCents: 8_000, costCents: 3_000 });
    expect(scenario).toEqual({
      priceCents: 8_000,
      costCents: 3_000,
      fees: {
        percentBps: 600,
        percentFeeCents: 480,
        fixedFeeCents: 600,
        totalFeeCents: 1_080
      },
      shippingServiceFeeCents: 480,
      taxCents: 0,
      extraPercentCents: 0,
      extraFixedCents: 0,
      totalDeductionsCents: 1_560,
      netReceivableCents: 6_440,
      profitCents: 3_440,
      marginBps: 4_300,
      policyVersion: TIKTOK_POLICY_VERSION
    });
  });

  it("teto de R$50 na taxa de envio: preco alto capa a taxa proporcional", () => {
    const scenario = evaluateTikTokPrice({ priceCents: 100_000, costCents: 30_000 });
    expect(scenario.fees).toEqual({
      percentBps: 600,
      percentFeeCents: 6_000,
      fixedFeeCents: 600,
      totalFeeCents: 6_600
    });
    expect(scenario.shippingServiceFeeCents).toBe(5_000);
  });

  it("aplica imposto e encargo extra sobre o preco", () => {
    const scenario = evaluateTikTokPrice({
      priceCents: 8_000,
      costCents: 3_000,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 150
    });
    expect(scenario.taxCents).toBe(480);
    expect(scenario.extraPercentCents).toBe(160);
    expect(scenario.extraFixedCents).toBe(150);
    expect(scenario.totalDeductionsCents).toBe(1_080 + 480 + 480 + 160 + 150);
  });
});
```

- [ ] **Step 7: Rodar o teste pra confirmar que falha**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: FAIL (`evaluateTikTokPrice is not a function` ou similar).

- [ ] **Step 8: Implementar `evaluateTikTokPrice`**

Adicione a `lib/tiktok-pricing.ts` (depois de `calculateShippingServiceFeeCents`):

```ts
export function evaluateTikTokPrice(input: TikTokScenarioInput): TikTokScenario {
  validateScenarioInput(input);

  const taxBps = input.taxBps ?? 0;
  const extraPercentBps = input.extraPercentBps ?? 0;
  const extraFixedCents = input.extraFixedCents ?? 0;
  const fees = calculateTikTokFees(input);
  const shippingServiceFeeCents = calculateShippingServiceFeeCents(input.priceCents);
  const taxCents = roundBasisPointsAmount(input.priceCents, taxBps);
  const extraPercentCents = roundBasisPointsAmount(input.priceCents, extraPercentBps);
  const totalDeductionsCents =
    fees.totalFeeCents +
    shippingServiceFeeCents +
    taxCents +
    extraPercentCents +
    extraFixedCents;
  const netReceivableCents = input.priceCents - totalDeductionsCents;
  const profitCents = netReceivableCents - input.costCents;

  return {
    priceCents: input.priceCents,
    costCents: input.costCents,
    fees,
    shippingServiceFeeCents,
    taxCents,
    extraPercentCents,
    extraFixedCents,
    totalDeductionsCents,
    netReceivableCents,
    profitCents,
    marginBps: calculateMarginBps(profitCents, input.priceCents),
    policyVersion: TIKTOK_POLICY_VERSION
  };
}

function validateScenarioInput(input: TikTokScenarioInput): void {
  assertPositivePrice(input.priceCents);
  assertNonNegativeCents(input.costCents, "costCents");
  assertNonNegativeBasisPoints(input.taxBps ?? 0, "taxBps");
  assertNonNegativeBasisPoints(input.extraPercentBps ?? 0, "extraPercentBps");
  assertNonNegativeCents(input.extraFixedCents ?? 0, "extraFixedCents");
}
```

- [ ] **Step 9: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: PASS (7 testes no total).

- [ ] **Step 10: Commit**

```bash
git add lib/tiktok-pricing.ts tests/tiktok-pricing.test.ts
git commit -m "feat(pricing): calcular cenario de preco TikTok Shop (evaluateTikTokPrice)"
```

- [ ] **Step 11: Adicionar teste de `findMinimumTikTokPrice` (falhando)**

Adicione ao final de `tests/tiktok-pricing.test.ts`:

```ts
describe("findMinimumTikTokPrice", () => {
  it("resolve dentro da faixa abaixo de R$50 (comissao 10%+R$4)", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 1_000,
      desiredMarginBps: 1_000
    });
    expect(scenario.priceCents).toBe(1_893);
    expect(scenario.marginBps).toBeGreaterThanOrEqual(1_000);
    // preco-1 nao deve atingir a meta - confirma que 1893 e o minimo, nao so "um" preco valido
    const oneCentLess = evaluateTikTokPrice({ priceCents: 1_892, costCents: 1_000 });
    expect(oneCentLess.marginBps).toBeLessThan(1_000);
  });

  it("resolve cruzando pra faixa >= R$50 (comissao cai pra 6%+R$6)", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 3_000,
      desiredMarginBps: 2_000
    });
    expect(scenario.priceCents).toBe(5_295);
    expect(scenario.marginBps).toBe(2_000);
    const oneCentLess = evaluateTikTokPrice({ priceCents: 5_294, costCents: 3_000 });
    expect(oneCentLess.marginBps).toBeLessThan(2_000);
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 1_000,
      desiredMarginBps: 0,
      minimumPriceCents: 10_000
    });
    expect(scenario.priceCents).toBe(10_000);
  });

  it("lanca RangeError quando a margem e inalcancavel", () => {
    expect(() =>
      findMinimumTikTokPrice({ costCents: 1_000, desiredMarginBps: 9_900 })
    ).toThrow(RangeError);
  });
});
```

- [ ] **Step 12: Rodar o teste pra confirmar que falha**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: FAIL (`findMinimumTikTokPrice is not a function`).

- [ ] **Step 13: Implementar `findMinimumTikTokPrice`**

Adicione ao final de `lib/tiktok-pricing.ts`:

```ts
export function findMinimumTikTokPrice(input: TikTokTargetInput): TikTokScenario {
  validateTargetInput(input);

  const minimumPriceCents = Math.max(input.minimumPriceCents ?? 1, 1);
  for (const band of SEARCH_BANDS) {
    const low = Math.max(band.minimum, minimumPriceCents);
    const high = band.maximum;
    if (low > high) continue;

    const candidate = searchBand(input, low, high);
    if (candidate) return candidate;
  }

  throw new RangeError(
    `Margem de ${input.desiredMarginBps} bps inalcançável até ` +
    `${MAX_MARKETPLACE_PRICE_CENTS} centavos`
  );
}

// Dentro de uma faixa de comissao fixa, a margem cresce de forma
// monotonica com o preco (taxa proporcional constante, custo fixo diluido
// por um preco maior) - inclusive atravessando o teto da taxa de envio,
// que so passa a ficar constante (nunca reduz a margem). Isso garante que
// a busca binaria encontra o menor preco que atinge a meta.
function searchBand(
  input: TikTokTargetInput,
  low: number,
  high: number
): TikTokScenario | null {
  const highScenario = evaluateAt(input, high);
  if (!meetsTarget(highScenario, input)) return null;

  const lowScenario = evaluateAt(input, low);
  if (meetsTarget(lowScenario, input)) return lowScenario;

  let lo = low;
  let hi = high;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (meetsTarget(evaluateAt(input, mid), input)) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return evaluateAt(input, lo);
}

function evaluateAt(input: TikTokTargetInput, priceCents: number): TikTokScenario {
  return evaluateTikTokPrice({
    priceCents,
    costCents: input.costCents,
    taxBps: input.taxBps,
    extraPercentBps: input.extraPercentBps,
    extraFixedCents: input.extraFixedCents
  });
}

function meetsTarget(scenario: TikTokScenario, input: TikTokTargetInput): boolean {
  return scenario.marginBps >= input.desiredMarginBps;
}

function validateTargetInput(input: TikTokTargetInput): void {
  validateScenarioInput({ ...input, priceCents: 1 });
  assertNonNegativeBasisPoints(input.desiredMarginBps, "desiredMarginBps");
  if (input.minimumPriceCents !== undefined) {
    assertPositivePrice(input.minimumPriceCents);
    if (input.minimumPriceCents > MAX_MARKETPLACE_PRICE_CENTS) {
      throw new RangeError(
        `minimumPriceCents não pode exceder ${MAX_MARKETPLACE_PRICE_CENTS}`
      );
    }
  }
}
```

- [ ] **Step 14: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: PASS (11 testes no total).

- [ ] **Step 15: Rodar `npx tsc --noEmit` pra confirmar que não quebrou tipos em nenhum outro lugar**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 16: Commit**

```bash
git add lib/tiktok-pricing.ts tests/tiktok-pricing.test.ts
git commit -m "feat(pricing): buscar preco minimo TikTok Shop por margem alvo"
```

---

### Task 2: `app/api/projects/[id]/generate-tiktok-prices/route.ts` — geração em lote

**Files:**
- Create: `app/api/projects/[id]/generate-tiktok-prices/route.ts`
- Test: `tests/generate-tiktok-prices-route.test.ts`
- Reference (não modificar, só ler): `app/api/projects/[id]/generate-shopee-prices/route.ts` (padrão a seguir), `tests/generate-shopee-prices-route.test.ts` (padrão de teste a seguir)

**Interfaces:**
- Consumes: `findMinimumTikTokPrice`, `TIKTOK_POLICY_VERSION` de `lib/tiktok-pricing.ts` (Task 1); `basisPointsToPercent`, `centsToMoney`, `moneyToCents`, `percentToBasisPoints` de `lib/marketplace-pricing.ts`; `parseBrazilianNumber` de `lib/utils`; `fromJsonString` de `lib/json`; `canAccessProject` de `lib/project-context`; `getSessionUser` de `lib/session`; `prisma` de `lib/prisma`.
- Produces: `POST` handler que cria um `PricingRun` (`marketplace: "tiktok"`) e `PricingProductResult[]` associados — consumido pela Task 8 (UI) e indiretamente pela Task 3/4 (aprovação lê os `PricingProductResult` criados aqui).

- [ ] **Step 1: Escrever o teste da rota (falhando)**

Crie `tests/generate-tiktok-prices-route.test.ts` (mesma estrutura de `tests/generate-shopee-prices-route.test.ts`, sem `sellerType`/`configFindUnique`):

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn() }));

const {
  projectFindUnique,
  productFindMany,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate,
  transaction
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productFindMany },
    pricingRun: {
      create: pricingRunCreate,
      update: pricingRunUpdate
    },
    pricingProductResult: { create: pricingProductResultCreate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/projects/[id]/generate-tiktok-prices/route";
import { canAccessProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { TIKTOK_POLICY_VERSION } from "@/lib/tiktok-pricing";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1", name: "TikTok" };
const parent = {
  id: "parent1",
  sku: "SKU-PAI",
  originalName: "Produto pai",
  price: 100,
  rawSpreadsheetData: JSON.stringify({
    Custo: "50,00",
    tokenPrivado: "nao-persistir"
  })
};
const withoutCost = {
  id: "parent2",
  sku: "SEM-CUSTO",
  originalName: "Produto sem custo",
  price: 80,
  rawSpreadsheetData: JSON.stringify({ Custo: "" })
};

function request(body: Record<string, unknown> = {}) {
  return new Request(
    "http://localhost/api/projects/proj1/generate-tiktok-prices",
    { method: "POST", body: JSON.stringify(body) }
  );
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(canAccessProject).mockReset();
  projectFindUnique.mockReset();
  productFindMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (callback) => callback({
    pricingProductResult: { create: pricingProductResultCreate }
  }));
});

describe("POST /api/projects/[id]/generate-tiktok-prices", () => {
  it("sem autorizacao nao cria rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(401);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("nega projeto sem acesso antes de criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(false);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(404);
    expect(pricingRunCreate).not.toHaveBeenCalled();
  });

  it("rejeita parametros financeiros invalidos sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(true);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request({
      marginPercent: "vinte",
      taxPercent: 5
    }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(400);
    expect(pricingRunCreate).not.toHaveBeenCalled();
  });

  it("consulta somente pais, registra erro pra produto sem custo e persiste a rodada TikTok", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([parent, withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(request({
      marginPercent: 20,
      taxPercent: 5,
      extraPercent: 1.5,
      extraFixedFee: 2
    }), {
      params: Promise.resolve({ id: "proj1" })
    });
    const payload = await response.json();

    expect(productFindMany).toHaveBeenCalledWith({
      where: {
        projectId: "proj1",
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ],
        status: { not: "prohibited" }
      },
      select: {
        id: true,
        sku: true,
        originalName: true,
        price: true,
        rawSpreadsheetData: true
      }
    });
    expect(pricingRunCreate).toHaveBeenCalledWith({
      data: {
        name: "Projeto TikTok",
        userId: "u1",
        projectId: "proj1",
        marketplace: "tiktok",
        policyVersion: TIKTOK_POLICY_VERSION,
        totalRows: 2,
        status: "processing"
      }
    });
    expect(pricingProductResultCreate).toHaveBeenCalledTimes(2);
    expect(pricingProductResultCreate).toHaveBeenCalledWith({
      data: {
        pricingRunId: "run1",
        productReviewId: "parent2",
        sku: "SEM-CUSTO",
        productName: "Produto sem custo",
        cost: null,
        currentPrice: 80,
        error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
        status: "error"
      }
    });
    const [okCall] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    expect(okCall[0].data).toEqual(expect.objectContaining({
      pricingRunId: "run1",
      productReviewId: "parent1",
      sku: "SKU-PAI",
      productName: "Produto pai",
      cost: 50,
      currentPrice: 100,
      taxPercent: 5,
      extraPercent: 1.5,
      extraFixedFee: 2,
      desiredMarginPercent: 20,
      status: "ok"
    }));
    expect(okCall[0].data.rawInput).not.toContain("tokenPrivado");
    expect(payload).toEqual({
      ok: true,
      total: 2,
      priced: 1,
      skipped: 1,
      failed: 0,
      runId: "run1"
    });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: {
        status: "completed",
        okRows: 1,
        errorRows: 0
      }
    });
  });

  it("mantem a contagem de precificados quando outro pai falha no calculo", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([
      parent,
      {
        ...parent,
        id: "parent-inviavel",
        sku: "INVIAVEL",
        rawSpreadsheetData: JSON.stringify({ Custo: 2_000_000 })
      }
    ]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(request({
      marginPercent: 9_990,
      taxPercent: 0
    }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(await response.json()).toEqual({
      ok: true,
      total: 2,
      priced: 1,
      skipped: 0,
      failed: 1,
      runId: "run1"
    });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: {
        status: "completed_with_errors",
        okRows: 1,
        errorRows: 1
      }
    });
    consoleError.mockRestore();
  });
});
```

- [ ] **Step 2: Rodar o teste pra confirmar que falha**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts`
Expected: FAIL (`Cannot find module '@/app/api/projects/[id]/generate-tiktok-prices/route'`).

- [ ] **Step 3: Criar a rota**

Crie `app/api/projects/[id]/generate-tiktok-prices/route.ts`:

```ts
import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import {
  basisPointsToPercent,
  centsToMoney,
  moneyToCents,
  percentToBasisPoints
} from "@/lib/marketplace-pricing";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { findMinimumTikTokPrice, TIKTOK_POLICY_VERSION } from "@/lib/tiktok-pricing";
import { parseBrazilianNumber } from "@/lib/utils";

type GenerateTikTokBody = {
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
};

type TikTokProduct = {
  id: string;
  sku: string | null;
  originalName: string;
  price: number | null;
  rawSpreadsheetData: string | null;
};

type PersistedTikTokResult = {
  data: {
    pricingRunId: string;
    productReviewId: string;
    sku: string | null;
    productName: string;
    cost: number;
    currentPrice: number | null;
    suggestedPrice: number;
    marketplaceFeePercent: number;
    marketplaceFeeAmount: number;
    fixedFeeAmount: number;
    shippingCostAmount: number;
    buyerFreeShipping: boolean;
    taxPercent: number;
    extraFixedFee: number;
    extraPercent: number;
    desiredMarginPercent: number;
    rawInput: string;
    rawMarketplaceFee: string;
    status: "ok";
  };
};

const PERSISTENCE_BATCH_SIZE = 20;

function readCost(raw: Record<string, unknown>): number | null {
  return parseBrazilianNumber(
    (
      raw.Custo ??
      raw.custo ??
      raw["Custo (R$)"] ??
      raw["Custo do produto"] ??
      raw["Preço de Custo"] ??
      raw["Preco de Custo"]
    ) as never
  );
}

function parseBody(value: unknown): GenerateTikTokBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const marginPercent = readNonNegativeNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);

  if (
    marginPercent == null ||
    taxPercent == null ||
    extraPercent === null ||
    extraFixedFee === null
  ) {
    return null;
  }

  return {
    marginPercent,
    taxPercent,
    ...(extraPercent === undefined ? {} : { extraPercent }),
    ...(extraFixedFee === undefined ? {} : { extraFixedFee })
  };
}

function readNonNegativeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function readOptionalNonNegativeNumber(
  value: unknown
): number | null | undefined {
  return value === undefined ? undefined : readNonNegativeNumber(value);
}

function calculateProduct(
  product: TikTokProduct,
  runId: string,
  body: GenerateTikTokBody
): PersistedTikTokResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readCost(raw);
  if (cost == null || cost <= 0) return null;

  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost, "cost");
  const currentPrice = product.price == null
    ? null
    : centsToMoney(moneyToCents(product.price, "currentPrice"));
  const desiredMarginBps = percentToBasisPoints(
    body.marginPercent,
    "marginPercent"
  );
  const taxBps = percentToBasisPoints(body.taxPercent, "taxPercent");
  const extraPercentBps = percentToBasisPoints(extraPercent, "extraPercent");
  const extraFixedCents = moneyToCents(extraFixedFee, "extraFixedFee");
  const normalizedCost = centsToMoney(costCents);
  const normalizedMarginPercent = basisPointsToPercent(desiredMarginBps);
  const normalizedTaxPercent = basisPointsToPercent(taxBps);
  const normalizedExtraPercent = basisPointsToPercent(extraPercentBps);
  const normalizedExtraFixedFee = centsToMoney(extraFixedCents);
  const scenario = findMinimumTikTokPrice({
    costCents,
    desiredMarginBps,
    taxBps,
    extraPercentBps,
    extraFixedCents
  });

  return {
    data: {
      pricingRunId: runId,
      productReviewId: product.id,
      sku: product.sku,
      productName: product.originalName,
      cost: normalizedCost,
      currentPrice,
      suggestedPrice: centsToMoney(scenario.priceCents),
      marketplaceFeePercent: basisPointsToPercent(scenario.fees.percentBps),
      marketplaceFeeAmount: centsToMoney(scenario.fees.percentFeeCents),
      fixedFeeAmount: centsToMoney(scenario.fees.fixedFeeCents),
      shippingCostAmount: centsToMoney(scenario.shippingServiceFeeCents),
      buyerFreeShipping: false,
      taxPercent: normalizedTaxPercent,
      extraFixedFee: normalizedExtraFixedFee,
      extraPercent: normalizedExtraPercent,
      desiredMarginPercent: normalizedMarginPercent,
      rawInput: JSON.stringify({
        cost: normalizedCost,
        currentPrice,
        marginPercent: normalizedMarginPercent,
        taxPercent: normalizedTaxPercent,
        extraPercent: normalizedExtraPercent,
        extraFixedFee: normalizedExtraFixedFee
      }),
      rawMarketplaceFee: JSON.stringify(scenario.fees),
      status: "ok"
    }
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Nao autenticado." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) {
    return NextResponse.json(
      { ok: false, error: "Projeto nao encontrado." },
      { status: 404 }
    );
  }

  const body = parseBody(await request.json().catch(() => null));
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Parametros financeiros invalidos." },
      { status: 400 }
    );
  }

  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      status: { not: "prohibited" }
    },
    select: {
      id: true,
      sku: true,
      originalName: true,
      price: true,
      rawSpreadsheetData: true
    }
  });

  const run = await prisma.pricingRun.create({
    data: {
      name: `Projeto ${project.name}`,
      userId: user.id,
      projectId: id,
      marketplace: "tiktok",
      policyVersion: TIKTOK_POLICY_VERSION,
      totalRows: products.length,
      status: "processing"
    }
  });

  let skipped = 0;
  let failed = 0;
  let persistenceFailed = 0;
  const results: PersistedTikTokResult[] = [];
  for (const product of products) {
    const raw = fromJsonString<Record<string, unknown>>(
      product.rawSpreadsheetData,
      {}
    );
    const cost = readCost(raw);
    if (cost == null || cost <= 0) {
      skipped++;
      // Sem custo nao pode ser precificado, mas ainda precisa aparecer na
      // revisao (como erro) - senao o produto some da lista sem explicacao.
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
          status: "error"
        }
      });
      continue;
    }
    try {
      const result = calculateProduct(product, run.id, body);
      if (!result) {
        skipped++;
        continue;
      }
      results.push(result);
    } catch (error) {
      console.error(
        `[generate-tiktok-prices] falha ao precificar produto ${product.id}:`,
        error instanceof Error ? error.message : error
      );
      failed++;
    }
  }

  for (
    let start = 0;
    start < results.length;
    start += PERSISTENCE_BATCH_SIZE
  ) {
    const batch = results.slice(start, start + PERSISTENCE_BATCH_SIZE);
    try {
      await prisma.$transaction(async (transaction) => {
        await Promise.all(
          batch.map((result) =>
            transaction.pricingProductResult.create(result)
          )
        );
      });
    } catch (error) {
      console.error(
        "[generate-tiktok-prices] falha ao persistir lote:",
        error instanceof Error ? error.message : error
      );
      failed += batch.length;
      persistenceFailed += batch.length;
    }
  }

  const priced = results.length - persistenceFailed;
  await prisma.pricingRun.update({
    where: { id: run.id },
    data: {
      status: failed > 0 ? "completed_with_errors" : "completed",
      okRows: priced,
      errorRows: failed
    }
  });

  return NextResponse.json({
    ok: true,
    total: products.length,
    priced,
    skipped,
    failed,
    runId: run.id
  });
}
```

- [ ] **Step 4: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/projects/\[id\]/generate-tiktok-prices/route.ts tests/generate-tiktok-prices-route.test.ts
git commit -m "feat(pricing): gerar precificacao TikTok Shop em lote"
```

---

### Task 3: Estender `lib/marketplace-pricing.ts` pra aceitar `"tiktok"`

**Contexto importante (achado ao investigar o código, não estava no escopo original pedido pelo usuário — mas é obrigatório, senão a aprovação de preço TikTok quebra em runtime):** `lib/marketplace-pricing.ts` hoje restringe `type Marketplace = "mercado_livre" | "shopee"` e a função `parseMarketplace` lança erro pra qualquer outro valor. A função `deriveMarketplaceApprovalSnapshot` (usada por TODO fluxo de aprovação de preço, de qualquer marketplace) decide como calcular o cenário via `marketplace === "shopee" ? buildShopeeCalculation(...) : buildMlCalculation(...)` — um ternário de 2 vias. Sem esta task, uma tentativa de aprovar preço TikTok cairia incorretamente no branch do Mercado Livre (`buildMlCalculation`, que exige `categoryId`/cenário oficial que o TikTok não tem) e falharia.

**Files:**
- Modify: `lib/marketplace-pricing.ts:19` (tipo `Marketplace`), `:435-441` (`parseMarketplace`), `:443-492` (`resolveApprovalScenario`), `:277-289` (branch de `calculation`), `:520-530` (`readCurrentPolicyVersion`)
- Modify: `tests/pricing-approval-route.test.ts` (adicionar cobertura de aprovação `marketplace: "tiktok"`)

**Interfaces:**
- Consumes: `evaluateTikTokPrice`, `TIKTOK_POLICY_VERSION` de `lib/tiktok-pricing.ts` (Task 1, import dinâmico via `await import(...)`, mesmo padrão de `buildShopeeCalculation`).
- Produces: `Marketplace` agora inclui `"tiktok"` — consumido por `app/api/pricing/approvals/route.ts` (Task 4) e por `lib/bling-price-publish.ts` (já genérico, sem alteração de código, só se beneficia do tipo mais amplo).

- [ ] **Step 1: Escrever o teste de aprovação TikTok (falhando)**

Abra `tests/pricing-approval-route.test.ts` e, logo depois do bloco `vi.mock("@/lib/shopee-pricing", ...)` (linhas 49-55), adicione o mock equivalente pro TikTok:

```ts
const { evaluateTikTokPrice } = vi.hoisted(() => ({
  evaluateTikTokPrice: vi.fn()
}));
vi.mock("@/lib/tiktok-pricing", () => ({
  evaluateTikTokPrice,
  TIKTOK_POLICY_VERSION: "tiktok-br-2026-07"
}));
```

Depois, adicione um novo `describe` ao final do arquivo (antes do último `});` de fechamento do arquivo — confirme a indentação olhando o arquivo real):

```ts
describe("aprovacao TikTok Shop", () => {
  const tiktokResult = {
    id: "result-tiktok-1",
    productReviewId: "parent-1",
    categoryId: null,
    categoryStatus: null,
    categoryRevision: 0,
    categoryConfirmedAt: null,
    cost: 50,
    taxPercent: 5,
    extraPercent: 0,
    extraFixedFee: 0,
    shippingCostAmount: null,
    desiredMarginPercent: 20,
    productReview: parent,
    pricingRun: {
      projectId: "project-1",
      marketplace: "tiktok",
      policyVersion: "tiktok-br-2026-07",
      sellerType: null,
      sellerReputation: null,
      project
    }
  };

  beforeEach(() => {
    resultFindUnique.mockResolvedValue(tiktokResult);
    configFindUnique.mockResolvedValue(null);
    productFindMany.mockResolvedValue([]);
    evaluateTikTokPrice.mockReturnValue({
      priceCents: 8_000,
      costCents: 5_000,
      fees: { percentBps: 600, percentFeeCents: 480, fixedFeeCents: 600, totalFeeCents: 1_080 },
      shippingServiceFeeCents: 480,
      taxCents: 400,
      extraPercentCents: 0,
      extraFixedCents: 0,
      totalDeductionsCents: 1_960,
      netReceivableCents: 6_040,
      profitCents: 1_040,
      marginBps: 1_300,
      policyVersion: "tiktok-br-2026-07"
    });
    approvalUpsert.mockResolvedValue({
      id: "approval-tiktok-1",
      status: "approved",
      approvedPriceCents: 8_000
    });
    transaction.mockImplementation(async (callback: any) => callback({
      pricingProductResult: { findUnique: resultFindUnique },
      pricingListingScenario: { findUnique: scenarioFindUnique },
      projectMarketplaceConfig: { findUnique: configFindUnique },
      productReview: { findMany: productFindMany },
      marketplacePriceApproval: { upsert: approvalUpsert }
    }));
  });

  it("aprova preco TikTok usando evaluateTikTokPrice, sem exigir cenario de anuncio", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(true);

    const response = await POST(new Request("http://localhost/api/pricing/approvals", {
      method: "POST",
      body: JSON.stringify({
        pricingProductResultId: "result-tiktok-1",
        approvedPriceCents: 8_000,
        pricingListingScenarioId: null
      })
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(evaluateTikTokPrice).toHaveBeenCalledWith({
      priceCents: 8_000,
      costCents: 5_000,
      taxBps: 500,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(scenarioFindUnique).not.toHaveBeenCalled();
    expect(approvalUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ marketplace: "tiktok" })
      })
    );
  });

  it("rejeita pricingListingScenarioId informado pro TikTok (igual a Shopee)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(canAccessProject).mockReturnValue(true);

    const response = await POST(new Request("http://localhost/api/pricing/approvals", {
      method: "POST",
      body: JSON.stringify({
        pricingProductResultId: "result-tiktok-1",
        approvedPriceCents: 8_000,
        pricingListingScenarioId: "algum-cenario"
      })
    }));

    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(payload.error).toMatch(/não aceita cenário/i);
  });
});
```

**Nota pra quem implementar:** os mocks `resultFindUnique`, `configFindUnique`, `productFindMany`, `transaction`, `approvalUpsert`, `scenarioFindUnique`, `user`, `project`, `parent` já existem no arquivo (ver linhas 1-90 já lidas) — reaproveite exatamente os mesmos, não recrie.

- [ ] **Step 2: Rodar o teste pra confirmar que falha**

Run: `npx vitest run tests/pricing-approval-route.test.ts`
Expected: FAIL — o erro esperado é `"Marketplace da rodada inválido."` (400/422) em vez de sucesso, porque `parseMarketplace`/`readApprovalMarketplace` ainda não aceitam `"tiktok"`.

- [ ] **Step 3: Ampliar o tipo `Marketplace` e `parseMarketplace`**

Em `lib/marketplace-pricing.ts`, linha 19, troque:

```ts
export type Marketplace = "mercado_livre" | "shopee";
```

por:

```ts
export type Marketplace = "mercado_livre" | "shopee" | "tiktok";
```

E a função `parseMarketplace` (linhas 435-441):

```ts
function parseMarketplace(value: string): Marketplace {
  if (value === "mercado_livre" || value === "shopee") return value;
  throw new MarketplaceApprovalError(
    "Marketplace da rodada inválido.",
    422
  );
}
```

por:

```ts
function parseMarketplace(value: string): Marketplace {
  if (value === "mercado_livre" || value === "shopee" || value === "tiktok") {
    return value;
  }
  throw new MarketplaceApprovalError(
    "Marketplace da rodada inválido.",
    422
  );
}
```

- [ ] **Step 4: Tratar `"tiktok"` como sem cenário de anúncio (igual Shopee) em `resolveApprovalScenario`**

Na função `resolveApprovalScenario` (linhas 443-492), troque a primeira condição:

```ts
async function resolveApprovalScenario(
  database: ApprovalDatabase,
  marketplace: Marketplace,
  resultId: string,
  scenarioId: string | null
): Promise<ApprovalScenario | null> {
  if (marketplace === "shopee") {
    if (scenarioId !== null) {
      throw new MarketplaceApprovalError(
        "Shopee não aceita cenário de anúncio.",
        400
      );
    }
    return null;
  }
```

por:

```ts
async function resolveApprovalScenario(
  database: ApprovalDatabase,
  marketplace: Marketplace,
  resultId: string,
  scenarioId: string | null
): Promise<ApprovalScenario | null> {
  if (marketplace === "shopee" || marketplace === "tiktok") {
    if (scenarioId !== null) {
      throw new MarketplaceApprovalError(
        `${marketplace === "shopee" ? "Shopee" : "TikTok Shop"} não aceita cenário de anúncio.`,
        400
      );
    }
    return null;
  }
```

- [ ] **Step 5: Ampliar `readCurrentPolicyVersion` com o branch TikTok**

Troque (linhas 520-530):

```ts
async function readCurrentPolicyVersion(
  marketplace: Marketplace
): Promise<string> {
  if (marketplace === "shopee") {
    const shopee = await import("@/lib/shopee-pricing");
    return normalizePolicyVersion(shopee.SHOPEE_POLICY_VERSION);
  }
  return normalizePolicyVersion(
    MERCADO_LIVRE_APPROVAL_POLICY_VERSION
  );
}
```

por:

```ts
async function readCurrentPolicyVersion(
  marketplace: Marketplace
): Promise<string> {
  if (marketplace === "shopee") {
    const shopee = await import("@/lib/shopee-pricing");
    return normalizePolicyVersion(shopee.SHOPEE_POLICY_VERSION);
  }
  if (marketplace === "tiktok") {
    const tiktok = await import("@/lib/tiktok-pricing");
    return normalizePolicyVersion(tiktok.TIKTOK_POLICY_VERSION);
  }
  return normalizePolicyVersion(
    MERCADO_LIVRE_APPROVAL_POLICY_VERSION
  );
}
```

- [ ] **Step 6: Adicionar `buildTikTokCalculation` e usar no branch de `calculation`**

Troque o trecho de `calculation` dentro de `deriveMarketplaceApprovalSnapshot` (linhas 277-289):

```ts
  const calculation = input.authoritativeCalculation ?? (
    marketplace === "shopee"
    ? await buildShopeeCalculation(
        result,
        input.approvedPriceCents,
        costCents
      )
    : await buildMlCalculation(
        result,
        scenario!,
        input.approvedPriceCents,
        costCents
      ));
  if (input.authoritativeCalculation && marketplace !== "mercado_livre") {
    throw new MarketplaceApprovalError(
      "Cálculo autoritativo externo inválido para este marketplace.",
      422
    );
  }
```

por:

```ts
  const calculation = input.authoritativeCalculation ?? (
    marketplace === "shopee"
    ? await buildShopeeCalculation(
        result,
        input.approvedPriceCents,
        costCents
      )
    : marketplace === "tiktok"
    ? await buildTikTokCalculation(
        result,
        input.approvedPriceCents,
        costCents
      )
    : await buildMlCalculation(
        result,
        scenario!,
        input.approvedPriceCents,
        costCents
      ));
  if (input.authoritativeCalculation && marketplace !== "mercado_livre") {
    throw new MarketplaceApprovalError(
      "Cálculo autoritativo externo inválido para este marketplace.",
      422
    );
  }
```

Depois, adicione a função `buildTikTokCalculation` logo após `buildShopeeCalculation` (que termina na linha 592, antes de `async function buildMlCalculation`):

```ts
async function buildTikTokCalculation(
  result: ApprovalResult,
  approvedPriceCents: number,
  costCents: number
): Promise<Record<string, string | number | boolean | null>> {
  const taxBps = percentToBasisPoints(
    result.taxPercent ?? 0,
    "taxPercent"
  );
  const extraPercentBps = percentToBasisPoints(
    result.extraPercent ?? 0,
    "extraPercent"
  );
  const extraFixedCents = moneyToCents(
    result.extraFixedFee ?? 0,
    "extraFixedFee"
  );
  const { evaluateTikTokPrice } = await import("@/lib/tiktok-pricing");
  const scenario = evaluateTikTokPrice({
    priceCents: approvedPriceCents,
    costCents,
    taxBps,
    extraPercentBps,
    extraFixedCents
  });

  return {
    taxBps,
    extraPercentBps,
    extraFixedCents,
    percentBps: scenario.fees.percentBps,
    percentFeeCents: scenario.fees.percentFeeCents,
    fixedFeeCents: scenario.fees.fixedFeeCents,
    shippingServiceFeeCents: scenario.shippingServiceFeeCents,
    totalFeeCents: scenario.fees.totalFeeCents,
    taxCents: scenario.taxCents,
    extraPercentCents: scenario.extraPercentCents,
    calculatedExtraFixedCents: scenario.extraFixedCents,
    totalDeductionsCents: scenario.totalDeductionsCents,
    netReceivableCents: scenario.netReceivableCents,
    profitCents: scenario.profitCents,
    marginBps: scenario.marginBps
  };
}
```

- [ ] **Step 7: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/pricing-approval-route.test.ts`
Expected: PASS (todos os testes existentes + os 2 novos do describe "aprovacao TikTok Shop").

- [ ] **Step 8: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 9: Commit**

```bash
git add lib/marketplace-pricing.ts tests/pricing-approval-route.test.ts
git commit -m "feat(pricing): aceitar TikTok Shop no fluxo de aprovacao de preco"
```

---

### Task 4: `app/api/pricing/approvals/route.ts` — aceitar `"tiktok"` no branch de aprovação

**Files:**
- Modify: `app/api/pricing/approvals/route.ts:106-136` (`readApprovalMarketplace`), `:40-78` (branch shopee/ml da `POST`)

**Interfaces:**
- Consumes: `Marketplace` ampliado de `lib/marketplace-pricing.ts` (Task 3).
- Produces: nenhuma interface nova — só amplia o comportamento já testado na Task 3 (o teste da Task 3 já cobre essa rota via `POST` importado no topo do arquivo de teste).

- [ ] **Step 1: Ajustar `readApprovalMarketplace`**

Troque (linhas 128-134):

```ts
  const marketplace = result.pricingRun.marketplace;
  if (marketplace !== "mercado_livre" && marketplace !== "shopee") {
    throw new MarketplaceApprovalError(
      "Marketplace da rodada inválido.",
      422
    );
  }
  return marketplace;
```

por:

```ts
  const marketplace = result.pricingRun.marketplace;
  if (
    marketplace !== "mercado_livre" &&
    marketplace !== "shopee" &&
    marketplace !== "tiktok"
  ) {
    throw new MarketplaceApprovalError(
      "Marketplace da rodada inválido.",
      422
    );
  }
  return marketplace;
```

- [ ] **Step 2: Ajustar o branch da `POST` pra usar o caminho simples (sem `authoritativeCalculation`) também pro TikTok**

Troque (linha 46):

```ts
    if (marketplace === "shopee") {
```

por:

```ts
    if (marketplace === "shopee" || marketplace === "tiktok") {
```

(O resto do bloco `if`/`else` já funciona sem alteração — o `else` é só pro Mercado Livre, que precisa da recotação em duas fases por causa da API oficial ao vivo; TikTok, como Shopee, não precisa disso.)

- [ ] **Step 3: Rodar o teste que já cobre essa rota (escrito na Task 3)**

Run: `npx vitest run tests/pricing-approval-route.test.ts`
Expected: PASS — os 2 testes do describe "aprovacao TikTok Shop" já validam esse comportamento; se a Task 3 rodou os steps na ordem, este teste já deveria estar passando, mas rode de novo pra confirmar que as duas edições (Task 3 + Task 4) funcionam juntas.

- [ ] **Step 4: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add app/api/pricing/approvals/route.ts
git commit -m "feat(pricing): liberar rota de aprovacao para marketplace tiktok"
```

---

### Task 5: `marketplace-config/[marketplace]/route.ts` — aceitar `"tiktok"` como canal configurável

**Files:**
- Modify: `app/api/projects/[id]/marketplace-config/[marketplace]/route.ts:10` (`MARKETPLACES`)
- Modify: `tests/marketplace-config-route.test.ts` (adicionar caso `PUT .../marketplace-config/tiktok`)

**Interfaces:**
- Consumes: nenhuma nova.
- Produces: permite que `components/BlingPricePublisher.tsx` (já genérico, sem alteração) salve `ProjectMarketplaceConfig` com `marketplace: "tiktok"` — consumido pela Task 8 (UI).

- [ ] **Step 1: Ler o teste existente pra confirmar o padrão de mock**

Leia `tests/marketplace-config-route.test.ts` do início (é o arquivo com 18 testes citado nas rodadas de teste anteriores desta sessão) pra confirmar os nomes exatos dos mocks (`listBlingSalesChannels` etc.) antes de escrever o novo caso — os nomes podem ter mudado desde a última vez que este plano foi revisado.

- [ ] **Step 2: Escrever o teste de config TikTok (falhando)**

Adicione um `it(...)` ao `describe` principal desse arquivo, espelhando exatamente o teste equivalente que já existe pra `PUT .../marketplace-config/shopee` (mesmo arranjo de mocks), trocando só o parâmetro de rota pra `marketplace: "tiktok"` e o corpo da requisição pra `{ blingStoreId: "<id-do-canal-mockado>" }` (sem `sellerType`, já que TikTok não usa). Verifique que a resposta é `200` e que `sellerType` salvo é `null` (mesmo comportamento hoje aplicado pro Mercado Livre, linha 62 do arquivo de rota: `const sellerType = marketplace === "shopee" ? requestedSellerType : null;`).

- [ ] **Step 3: Rodar o teste pra confirmar que falha**

Run: `npx vitest run tests/marketplace-config-route.test.ts`
Expected: FAIL com `{ ok: false, error: "Marketplace invalido." }` (400), porque `"tiktok"` ainda não está no `Set`.

- [ ] **Step 4: Ampliar o `Set` de marketplaces válidos**

Em `app/api/projects/[id]/marketplace-config/[marketplace]/route.ts`, linha 10, troque:

```ts
const MARKETPLACES = new Set(["mercado_livre", "shopee"]);
```

por:

```ts
const MARKETPLACES = new Set(["mercado_livre", "shopee", "tiktok"]);
```

- [ ] **Step 5: Rodar o teste pra confirmar que passa**

Run: `npx vitest run tests/marketplace-config-route.test.ts`
Expected: PASS (todos os testes existentes + o novo).

- [ ] **Step 6: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 7: Commit**

```bash
git add app/api/projects/\[id\]/marketplace-config/\[marketplace\]/route.ts tests/marketplace-config-route.test.ts
git commit -m "feat(pricing): permitir configurar canal Bling do TikTok Shop"
```

---

### Task 6: `components/TikTokPricingTable.tsx` — tabela de revisão/aprovação

**Files:**
- Create: `components/TikTokPricingTable.tsx`
- Reference (não modificar, só ler): `components/ShopeePricingTable.tsx` (fonte de todo o padrão replicado abaixo)

**Interfaces:**
- Consumes: `evaluateTikTokPrice`, `type TikTokScenario` de `lib/tiktok-pricing.ts` (Task 1); `BlingPricePublisher`, `type BlingPublisherSelection` de `components/BlingPricePublisher.tsx` (sem alteração — já genérico); `fromJsonString` de `lib/json`; `money` de `lib/utils`; `Button`, `Input` de `components/ui`.
- Produces: `export function TikTokPricingTable(props: TikTokPricingTableProps)`, `export type TikTokPricingTableResult` — consumidos pela Task 8 (`app/precificacao/page.tsx`).

Este componente é uma adaptação direta de `components/ShopeePricingTable.tsx`, removendo inteiramente o conceito de `sellerType`/`sellerTypeMismatch` (TikTok Shop só aceita CNPJ, sem variação de taxa por tipo de vendedor) e trocando `evaluateShopeePrice` por `evaluateTikTokPrice`. Não há teste unitário dedicado pra este componente no padrão atual do projeto (`ShopeePricingTable.tsx` também não tem um) — a cobertura vem da Task 9 (verificação manual no navegador).

- [ ] **Step 1: Criar o arquivo completo**

Crie `components/TikTokPricingTable.tsx`:

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import { Button, Input } from "@/components/ui";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { fromJsonString } from "@/lib/json";
import { evaluateTikTokPrice, type TikTokScenario } from "@/lib/tiktok-pricing";
import { money } from "@/lib/utils";

type TikTokApproval = {
  id: string;
  status: string;
  approvedPriceCents: number;
};

export type TikTokPricingTableResult = {
  id: string;
  productReviewId: string | null;
  productName: string;
  sku: string | null;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  rawMarketplaceFee: string | null;
  productReview: {
    blingProductId: string | null;
    ownImages?: string | null;
    marketplacePriceApprovals: TikTokApproval[];
  } | null;
};

type TikTokPricingTableProps = {
  projectId: string;
  runId: string;
  configuredStoreId?: string | null;
  results: TikTokPricingTableResult[];
};

type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  scenario: TikTokScenario | null;
};

type ApprovalAction = "approve" | "revoke";
type ActiveOperation = {
  token: number;
  controller: AbortController;
};

export function TikTokPricingTable({
  projectId,
  runId,
  configuredStoreId,
  results
}: TikTokPricingTableProps) {
  const router = useRouter();
  const contextKey = `${projectId}:${runId}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const operationsRef = useRef(new Map<string, ActiveOperation>());
  const operationTokenRef = useRef(0);
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(
    () => approvalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
  const [actions, setActions] = useState<Record<string, ApprovalAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    for (const operation of operationsRef.current.values()) {
      operation.controller.abort();
    }
    operationsRef.current.clear();
    setEditedPrices({});
    setEditedCosts({});
    setSelectedApprovalIds(new Set());
    setActions({});
    setErrors({});
  }, [contextKey]);

  useEffect(() => {
    for (const operation of operationsRef.current.values()) {
      operation.controller.abort();
    }
    operationsRef.current.clear();
    const nextApprovals = approvalsFromResults(results);
    setEditedPrices({});
    setEditedCosts({});
    setApprovals(nextApprovals);
    setActions({});
    setErrors({});
    setSelectedApprovalIds((current) => new Set(
      [...current].filter((approvalId) =>
        Object.values(nextApprovals).some((approval) =>
          approval.id === approvalId && approval.status === "approved"
        ))
    ));
  }, [results]);

  async function approve(result: TikTokPricingTableResult) {
    const presentation = presentationFor(
      result,
      editedPrices[result.id],
      editedCosts[result.id]
    );
    if (!presentation) return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingProductResultId: result.id,
          approvedPriceCents: presentation.priceCents,
          pricingListingScenarioId: null
        }),
        signal
      });
      const data = await response.json();
      if (
        !response.ok ||
        !data.ok ||
        !data.approval ||
        data.approval.status !== "approved"
      ) {
        throw new Error(data.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({
        ...current,
        [result.id]: {
          id: data.approval.id,
          status: "approved",
          approvedPriceCents: data.approval.approvedPriceCents
        }
      }));
      router.refresh();
    });
  }

  async function saveCost(resultId: string) {
    const raw = editedCosts[resultId];
    if (raw === undefined) return;
    const cents = parseMoneyCents(raw);
    if (cents == null || cents <= 0) return;
    try {
      const response = await fetch(`/api/pricing/results/${resultId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost: cents / 100 })
      });
      if (response.ok) router.refresh();
    } catch {
      // silencioso - o campo mantem o valor digitado, o usuario pode tentar de novo saindo do campo outra vez
    }
  }

  async function revoke(resultId: string, approval: TikTokApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(
        `/api/pricing/approvals/${approval.id}`,
        { method: "DELETE", signal }
      );
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Não foi possível retirar a aprovação.");
      }
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      setSelectedApprovalIds((current) => {
        const next = new Set(current);
        next.delete(approval.id);
        return next;
      });
      router.refresh();
    });
  }

  async function runApprovalAction(
    resultId: string,
    action: ApprovalAction,
    request: (signal: AbortSignal) => Promise<void>
  ) {
    if (operationsRef.current.has(resultId)) return;
    const operationContext = contextKey;
    const controller = new AbortController();
    const token = ++operationTokenRef.current;
    operationsRef.current.set(resultId, { token, controller });
    setActions((current) => ({ ...current, [resultId]: action }));
    setErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        contextRef.current === operationContext &&
        operationsRef.current.get(resultId)?.token === token
      ) {
        setErrors((current) => ({
          ...current,
          [resultId]: error instanceof Error
            ? error.message
            : "Não foi possível atualizar a aprovação."
        }));
      }
    } finally {
      const currentOperation = operationsRef.current.get(resultId);
      if (
        contextRef.current === operationContext &&
        currentOperation?.token === token
      ) {
        operationsRef.current.delete(resultId);
        setActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  function toggleSelection(approval: TikTokApproval) {
    if (approval.status !== "approved") return;
    setSelectedApprovalIds((current) => {
      const next = new Set(current);
      if (next.has(approval.id)) next.delete(approval.id);
      else next.add(approval.id);
      return next;
    });
  }

  const publisherSelections = useMemo(
    () => results.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (
        !result.productReviewId ||
        approval?.status !== "approved" ||
        !selectedApprovalIds.has(approval.id)
      ) {
        return [];
      }
      return [{
        approvalId: approval.id,
        productReviewId: result.productReviewId
      }];
    }),
    [approvals, results, selectedApprovalIds]
  );

  return (
    <section className="mt-7" aria-labelledby="tiktok-pricing-results-title">
      <div className="mb-3">
        <h2
          id="tiktok-pricing-results-title"
          className="text-lg font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Preços TikTok Shop
        </h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Simule o preço por produto-pai e aprove somente após revisar o retorno.
        </p>
      </div>

      <div
        className="overflow-x-auto rounded-card border"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <table className="w-full min-w-[1040px] text-left text-sm">
          <thead style={{ background: "var(--panel-inset)" }}>
            <tr>
              <Header className="w-12">Selecionar</Header>
              <Header>Produto / SKU</Header>
              <Header>Custo</Header>
              <Header>Preço recomendado</Header>
              <Header>Taxas</Header>
              <Header>Você recebe</Header>
              <Header>Lucro</Header>
              <Header>Margem</Header>
              <Header>Situação</Header>
              <Header>Ação</Header>
            </tr>
          </thead>
          <tbody>
            {results.map((result) => (
              <TikTokRow
                key={result.id}
                result={result}
                editedPrice={editedPrices[result.id]}
                editedCost={editedCosts[result.id]}
                approval={approvals[result.id]}
                selectedApprovalIds={selectedApprovalIds}
                action={actions[result.id]}
                error={errors[result.id]}
                onEdit={(value) => {
                  setEditedPrices((current) => ({
                    ...current,
                    [result.id]: value
                  }));
                  setErrors((current) => ({ ...current, [result.id]: "" }));
                }}
                onEditCost={(value) => {
                  setEditedCosts((current) => ({
                    ...current,
                    [result.id]: value
                  }));
                }}
                onCommitCost={() => void saveCost(result.id)}
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onToggleSelection={toggleSelection}
              />
            ))}
          </tbody>
        </table>
      </div>
      <BlingPricePublisher
        projectId={projectId}
        marketplace="tiktok"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        contextToken={runId}
        onRetainSelections={(approvalIds) =>
          setSelectedApprovalIds(new Set(approvalIds))}
      />
    </section>
  );
}

function TikTokRow({
  result,
  editedPrice,
  editedCost,
  approval,
  selectedApprovalIds,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onToggleSelection
}: {
  result: TikTokPricingTableResult;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  selectedApprovalIds: Set<string>;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: TikTokApproval) => void;
  onToggleSelection: (approval: TikTokApproval) => void;
}) {
  const presentation = useMemo(
    () => presentationFor(result, editedPrice, editedCost),
    [editedPrice, editedCost, result]
  );
  const approved = approval?.status === "approved";
  const selectable = approved;
  const selected = selectable && selectedApprovalIds.has(approval.id);
  const situation = approvalSituation({
    approval,
    selected,
    linked: Boolean(result.productReview?.blingProductId)
  });
  const initialPrice = result.suggestedPrice == null
    ? ""
    : formatDecimal(result.suggestedPrice);
  const initialCost = result.cost == null ? "" : formatDecimal(result.cost);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0];

  return (
    <tr className="border-t align-top" style={{ borderColor: "var(--line)" }}>
      <Cell>
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={selected}
          disabled={!selectable}
          onChange={() => approval && onToggleSelection(approval)}
        />
      </Cell>
      <Cell>
        <div className="flex min-w-0 items-center gap-3">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md" style={{ background: "var(--line)" }}>
            {thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbnail} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center"><ImageOff size={16} style={{ color: "var(--muted)" }} /></div>
            )}
          </div>
          <div className="min-w-0">
            <p className="font-medium" style={{ color: "var(--ink)" }}>
              {result.productName}
            </p>
            <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
              Produto-pai · {result.sku || "Sem SKU"}
            </p>
          </div>
        </div>
      </Cell>
      <Cell>
        <Input
          className="h-9 w-28 tabular-nums"
          aria-label={`Custo de ${result.productName}`}
          value={editedCost ?? initialCost}
          onChange={(event) => onEditCost(event.target.value)}
          onBlur={onCommitCost}
          inputMode="decimal"
          disabled={Boolean(action)}
        />
      </Cell>
      <Cell>
        <Input
          className="h-9 w-32 tabular-nums"
          aria-label={`Preço de ${result.productName}`}
          value={editedPrice ?? initialPrice}
          onChange={(event) => onEdit(event.target.value)}
          inputMode="decimal"
          disabled={Boolean(action)}
        />
      </Cell>
      <Cell>
        {presentation ? moneyFromCents(presentation.totalFeeCents) : "Preço inválido"}
      </Cell>
      <Cell>
        {presentation ? moneyFromCents(presentation.netReceivableCents) : "—"}
      </Cell>
      <Cell>
        {presentation ? moneyFromCents(presentation.profitCents) : "—"}
      </Cell>
      <Cell>
        {presentation ? percentFromBps(presentation.marginBps) : "—"}
      </Cell>
      <Cell>
        <p className="font-medium" style={{ color: situation.color }}>
          {situation.label}
        </p>
        {error && (
          <p className="mt-1 max-w-52 text-xs text-[color:var(--danger)]" role="alert">
            {error}
          </p>
        )}
      </Cell>
      <Cell>
        {approved ? (
          <Button
            variant="secondary"
            className="h-9 whitespace-nowrap px-3"
            disabled={Boolean(action)}
            onClick={() => onRevoke(approval)}
          >
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button
            className="h-9 whitespace-nowrap px-3"
            disabled={!presentation || Boolean(action)}
            onClick={onApprove}
          >
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : "Aprovar preço"}
          </Button>
        )}
      </Cell>
    </tr>
  );
}

function presentationFor(
  result: TikTokPricingTableResult,
  editedPrice: string | undefined,
  editedCost: string | undefined
): Presentation | null {
  const costCents = editedCost !== undefined
    ? parseMoneyCents(editedCost)
    : toCents(result.cost);
  if (editedPrice !== undefined) {
    const priceCents = parseMoneyCents(editedPrice);
    if (priceCents == null || priceCents <= 0 || costCents == null) return null;
    try {
      const scenario = evaluateTikTokPrice({
        priceCents,
        costCents,
        taxBps: percentToBps(result.taxPercent),
        extraPercentBps: percentToBps(result.extraPercent),
        extraFixedCents: toCents(result.extraFixedFee) ?? 0
      });
      return {
        priceCents,
        totalFeeCents: scenario.totalDeductionsCents,
        netReceivableCents: scenario.netReceivableCents,
        profitCents: scenario.profitCents,
        marginBps: scenario.marginBps,
        scenario
      };
    } catch {
      return null;
    }
  }
  return persistedPresentation(result, costCents);
}

function persistedPresentation(
  result: TikTokPricingTableResult,
  costCentsOverride?: number | null
): Presentation | null {
  const priceCents = toCents(result.suggestedPrice);
  const costCents = costCentsOverride !== undefined ? costCentsOverride : toCents(result.cost);
  if (priceCents == null || priceCents <= 0 || costCents == null) return null;
  const feeBreakdown = parseFeeBreakdown(result.rawMarketplaceFee);
  const marketplaceFeeCents = feeBreakdown?.totalFeeCents ??
    (toCents(result.marketplaceFeeAmount) ?? 0) +
      (toCents(result.fixedFeeAmount) ?? 0);
  const totalFeeCents =
    marketplaceFeeCents +
    roundedPercentAmount(priceCents, result.taxPercent) +
    roundedPercentAmount(priceCents, result.extraPercent) +
    (toCents(result.extraFixedFee) ?? 0) +
    (toCents(result.shippingCostAmount) ?? 0);
  const netReceivableCents = priceCents - totalFeeCents;
  const profitCents = netReceivableCents - costCents;
  return {
    priceCents,
    totalFeeCents,
    netReceivableCents,
    profitCents,
    marginBps: Math.round(profitCents * 10_000 / priceCents),
    scenario: null
  };
}

function approvalsFromResults(
  results: TikTokPricingTableResult[]
): Record<string, TikTokApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

function approvalSituation({
  approval,
  selected,
  linked
}: {
  approval: TikTokApproval | undefined;
  selected: boolean;
  linked: boolean;
}) {
  if (approval?.status === "stale") {
    return {
      label: "Aprovação desatualizada",
      color: "var(--danger)"
    };
  }
  if (!approval || approval.status !== "approved") {
    return {
      label: "Aguardando aprovação",
      color: "var(--muted)"
    };
  }
  if (!linked) {
    return {
      label: "Não vinculado no Bling",
      color: "var(--warn)"
    };
  }
  if (selected) {
    return {
      label: "Pronto para enviar",
      color: "var(--ok)"
    };
  }
  return { label: "Aprovado", color: "var(--ok)" };
}

function parseFeeBreakdown(
  value: string | null
): { totalFeeCents: number } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Number.isSafeInteger(parsed.totalFeeCents) &&
      (parsed.totalFeeCents as number) >= 0
      ? { totalFeeCents: parsed.totalFeeCents as number }
      : null;
  } catch {
    return null;
  }
}

function parseMoneyCents(value: string): number | null {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const cents = Math.round(parsed * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function toCents(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function percentToBps(value: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
}

function roundedPercentAmount(priceCents: number, percent: number | null) {
  return Math.round(priceCents * percentToBps(percent) / 10_000);
}

function formatDecimal(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function moneyFromCents(value: number) {
  return money(value / 100);
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 10_000);
}

function Header({
  children,
  className = ""
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`whitespace-nowrap px-3 py-3 text-xs font-semibold ${className}`}
      style={{ color: "var(--muted)" }}
    >
      {children}
    </th>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return (
    <td className="px-3 py-4 tabular-nums" style={{ color: "var(--ink)" }}>
      {children}
    </td>
  );
}
```

- [ ] **Step 2: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros (o arquivo ainda não é importado por nada — isso só confirma que compila isoladamente).

- [ ] **Step 3: Commit**

```bash
git add components/TikTokPricingTable.tsx
git commit -m "feat(pricing): tabela de revisao e aprovacao TikTok Shop"
```

---

### Task 7: `components/TikTokPricingPanel.tsx` — painel de regras + geração

**Files:**
- Create: `components/TikTokPricingPanel.tsx`
- Reference (não modificar, só ler): `components/ShopeePricingPanel.tsx`

**Interfaces:**
- Consumes: `Button`, `Input` de `components/ui`.
- Produces: `export function TikTokPricingPanel({ projectId }: { projectId: string })` — consumido pela Task 8.

Adaptação de `components/ShopeePricingPanel.tsx` sem o `<Select>` de "Tipo de vendedor" (TikTok não tem esse conceito) e chamando `/api/projects/${projectId}/generate-tiktok-prices` em vez de `generate-shopee-prices`. Mesmo assim, ainda precisa carregar/exigir `blingStoreId` configurado antes de habilitar a geração — mantém esse comportamento pra ficar consistente com a Shopee (evita gerar precificação pra um canal que ainda não tem loja Bling vinculada).

- [ ] **Step 1: Criar o arquivo completo**

Crie `components/TikTokPricingPanel.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";

type MarketplaceConfig = {
  marketplace: string;
  blingStoreId: string | null;
};

export function TikTokPricingPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [blingStoreId, setBlingStoreId] = useState<string | null>(null);
  const [marginPercent, setMarginPercent] = useState("20");
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [configLoading, setConfigLoading] = useState(true);
  const [generationLoading, setGenerationLoading] = useState(false);
  const [configMessage, setConfigMessage] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const configEpochRef = useRef(0);
  const generationEpochRef = useRef(0);

  useEffect(() => {
    const configEpoch = ++configEpochRef.current;
    ++generationEpochRef.current;
    const controller = new AbortController();

    setBlingStoreId(null);
    setConfigLoading(true);
    setGenerationLoading(false);
    setConfigMessage("");
    setGenerationMessage("");

    async function loadConfig() {
      try {
        const response = await fetch(
          `/api/projects/${projectId}/marketplace-config`,
          { signal: controller.signal }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "Falha ao carregar a configuração TikTok Shop.");
        }
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        const config = (data.configs as MarketplaceConfig[] | undefined)
          ?.find((item) => item.marketplace === "tiktok");
        if (config) setBlingStoreId(config.blingStoreId);
      } catch (error) {
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        setConfigMessage(
          error instanceof Error
            ? error.message
            : "Falha ao carregar a configuração TikTok Shop."
        );
      } finally {
        if (
          !controller.signal.aborted &&
          configEpoch === configEpochRef.current
        ) {
          setConfigLoading(false);
        }
      }
    }
    void loadConfig();
    return () => {
      controller.abort();
    };
  }, [projectId]);

  async function generate() {
    if (configLoading || generationLoading || !blingStoreId) {
      if (!configLoading && !blingStoreId) {
        setGenerationMessage(
          "Configure o canal do Bling pra este projeto antes de gerar preços TikTok Shop."
        );
      }
      return;
    }
    const generationEpoch = ++generationEpochRef.current;
    setGenerationLoading(true);
    setGenerationMessage("Gerando preços TikTok Shop...");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/generate-tiktok-prices`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            marginPercent: Number(marginPercent),
            taxPercent: Number(taxPercent),
            extraPercent: Number(extraPercent),
            extraFixedFee: Number(extraFixedFee)
          })
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao gerar preços TikTok Shop.");
      }
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(
        `Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`
      );
      router.refresh();
    } catch (error) {
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(
        error instanceof Error ? error.message : "Falha ao gerar preços TikTok Shop."
      );
    } finally {
      if (generationEpoch === generationEpochRef.current) {
        setGenerationLoading(false);
      }
    }
  }

  return (
    <section
      className="border-y py-4"
      style={{ borderColor: "var(--line)" }}
      aria-labelledby="tiktok-pricing-rules-title"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2
          id="tiktok-pricing-rules-title"
          className="text-base font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Regras desta rodada
        </h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Aplique a margem e os encargos do TikTok Shop.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <NumberField
          label="Margem %"
          value={marginPercent}
          onChange={setMarginPercent}
        />
        <NumberField
          label="Imposto %"
          value={taxPercent}
          onChange={setTaxPercent}
        />
        <NumberField
          label="Encargo extra %"
          value={extraPercent}
          onChange={setExtraPercent}
        />
        <NumberField
          label="Encargo extra R$"
          value={extraFixedFee}
          onChange={setExtraFixedFee}
        />
        <Button
          onClick={generate}
          disabled={generationLoading || configLoading}
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
      </div>
      {configMessage && (
        <p
          className="mt-3 text-sm font-medium"
          role="status"
          style={{ color: "var(--ink)" }}
        >
          {configMessage}
        </p>
      )}
      {generationMessage && (
        <p
          className="mt-3 text-sm font-medium"
          role="status"
          style={{ color: "var(--ink)" }}
        >
          {generationMessage}
        </p>
      )}
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
      {label}
      <Input
        className="mt-1 h-9 w-24 tabular-nums"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="decimal"
      />
    </label>
  );
}
```

- [ ] **Step 2: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Commit**

```bash
git add components/TikTokPricingPanel.tsx
git commit -m "feat(pricing): painel de regras e geracao TikTok Shop"
```

---

### Task 8: Ligar a 3ª aba — `PricingMarketplaceTabs.tsx` + `app/precificacao/page.tsx`

**Files:**
- Modify: `components/PricingMarketplaceTabs.tsx` (arquivo inteiro, é pequeno)
- Modify: `app/precificacao/page.tsx:1-38, 163-256`

**Interfaces:**
- Consumes: `TikTokPricingPanel` (Task 7), `TikTokPricingTable`, `type TikTokPricingTableResult` (Task 6).
- Produces: nenhuma — última task de wiring, consumida só pela Task 9 (verificação manual).

- [ ] **Step 1: Adicionar a aba "TikTok Shop"**

Substitua o conteúdo inteiro de `components/PricingMarketplaceTabs.tsx` por:

```tsx
import Link from "next/link";

export type PricingMarketplace = "mercado_livre" | "shopee" | "tiktok";

const tabs: Array<{ marketplace: PricingMarketplace; label: string }> = [
  { marketplace: "mercado_livre", label: "Mercado Livre" },
  { marketplace: "shopee", label: "Shopee" },
  { marketplace: "tiktok", label: "TikTok Shop" }
];

export function PricingMarketplaceTabs({
  active
}: {
  active: PricingMarketplace;
}) {
  return (
    <nav
      aria-label="Marketplace da precificação"
      className="mb-6 flex gap-2 border-b"
      style={{ borderColor: "var(--line)" }}
    >
      {tabs.map((tab) => {
        const isActive = tab.marketplace === active;
        return (
          <Link
            key={tab.marketplace}
            href={`/precificacao?marketplace=${tab.marketplace}`}
            aria-current={isActive ? "page" : undefined}
            className="focus-ring -mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors"
            style={{
              borderColor: isActive ? "var(--ink)" : "transparent",
              color: isActive ? "var(--ink)" : "var(--muted)"
            }}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
```

- [ ] **Step 2: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: erros em `app/precificacao/page.tsx`, esperado — o parsing de `marketplace` ainda não sabe resolver `"tiktok"` pro tipo `PricingMarketplace` ampliado, e isso vai gerar incompatibilidade de tipo nas comparações `marketplace === "mercado_livre" ? X : Y` que assumem só 2 valores. Isso confirma que a Task 2 do arquivo (abaixo) é necessária.

- [ ] **Step 3: Importar os componentes novos em `app/precificacao/page.tsx`**

No topo do arquivo, troque:

```ts
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import { ShopeePricingTable } from "@/components/ShopeePricingTable";
```

por:

```ts
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import { ShopeePricingTable } from "@/components/ShopeePricingTable";
import { TikTokPricingPanel } from "@/components/TikTokPricingPanel";
import {
  TikTokPricingTable,
  type TikTokPricingTableResult
} from "@/components/TikTokPricingTable";
```

- [ ] **Step 4: Ampliar o parsing do parâmetro `marketplace`**

Troque (linhas 36-38):

```ts
  const marketplace: PricingMarketplace = params.marketplace === "shopee"
    ? "shopee"
    : "mercado_livre";
```

por:

```ts
  const marketplace: PricingMarketplace = params.marketplace === "shopee"
    ? "shopee"
    : params.marketplace === "tiktok"
    ? "tiktok"
    : "mercado_livre";
```

- [ ] **Step 5: Ampliar o resumo da rodada (`shopeeSummary` vira genérico pra "não-ML")**

O bloco atual (linhas 172-182) já é genérico o bastante pra servir Shopee e TikTok igual (usa `totalRows`/`okRows`/`errorRows` da `PricingRun`, sem nada específico de Shopee) — só o nome da variável está amarrado ao Shopee. Troque a declaração:

```ts
  const shopeeSummary = {
    processed: latestRun?.totalRows ?? 0,
    ready: latestRun?.okRows ?? results.length,
    skipped: Math.max(
      0,
      (latestRun?.totalRows ?? 0) -
        (latestRun?.okRows ?? results.length) -
        (latestRun?.errorRows ?? 0)
    ),
    failed: latestRun?.errorRows ?? 0
  };
```

por:

```ts
  const flatMarketplaceSummary = {
    processed: latestRun?.totalRows ?? 0,
    ready: latestRun?.okRows ?? results.length,
    skipped: Math.max(
      0,
      (latestRun?.totalRows ?? 0) -
        (latestRun?.okRows ?? results.length) -
        (latestRun?.errorRows ?? 0)
    ),
    failed: latestRun?.errorRows ?? 0
  };
```

E troque todo uso de `shopeeSummary` no JSX (linhas 226-229) por `flatMarketplaceSummary` (mesmos 4 campos, mesma estrutura — só renomeando pra refletir que agora serve dois marketplaces).

- [ ] **Step 6: Renderizar o painel certo por marketplace**

Troque (linhas 203-211):

```tsx
      {currentProject ? (
        marketplace === "mercado_livre"
          ? <MlPricingPanel projectId={currentProject.id} />
          : <ShopeePricingPanel projectId={currentProject.id} />
      ) : (
        <Panel variant="flat" className="mb-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerar preços, acompanhar o mercado e manter concorrentes vinculados.
        </Panel>
      )}
```

por:

```tsx
      {currentProject ? (
        marketplace === "mercado_livre" ? (
          <MlPricingPanel projectId={currentProject.id} />
        ) : marketplace === "shopee" ? (
          <ShopeePricingPanel projectId={currentProject.id} />
        ) : (
          <TikTokPricingPanel projectId={currentProject.id} />
        )
      ) : (
        <Panel variant="flat" className="mb-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerar preços, acompanhar o mercado e manter concorrentes vinculados.
        </Panel>
      )}
```

- [ ] **Step 7: Renderizar o resumo certo por marketplace**

Troque (linhas 217-231):

```tsx
            {marketplace === "mercado_livre" ? (
              <>
                <Summary label="Processados" value={summary.processed} />
                <Summary label="Prontos" value={summary.ready} tone="var(--ok)" />
                <Summary label="Sem concorrente" value={summary.missingCompetitors} />
                <Summary label="Alertas" value={summary.alerts} tone={summary.alerts ? "var(--danger)" : undefined} />
              </>
            ) : (
              <>
                <Summary label="Processados" value={shopeeSummary.processed} />
                <Summary label="Sucesso" value={shopeeSummary.ready} tone="var(--ok)" />
                <Summary label="Pulados" value={shopeeSummary.skipped} />
                <Summary label="Falhas" value={shopeeSummary.failed} tone={shopeeSummary.failed ? "var(--danger)" : undefined} />
              </>
            )}
```

por:

```tsx
            {marketplace === "mercado_livre" ? (
              <>
                <Summary label="Processados" value={summary.processed} />
                <Summary label="Prontos" value={summary.ready} tone="var(--ok)" />
                <Summary label="Sem concorrente" value={summary.missingCompetitors} />
                <Summary label="Alertas" value={summary.alerts} tone={summary.alerts ? "var(--danger)" : undefined} />
              </>
            ) : (
              <>
                <Summary label="Processados" value={flatMarketplaceSummary.processed} />
                <Summary label="Sucesso" value={flatMarketplaceSummary.ready} tone="var(--ok)" />
                <Summary label="Pulados" value={flatMarketplaceSummary.skipped} />
                <Summary label="Falhas" value={flatMarketplaceSummary.failed} tone={flatMarketplaceSummary.failed ? "var(--danger)" : undefined} />
              </>
            )}
```

- [ ] **Step 8: Renderizar a tabela certa por marketplace**

Troque (linhas 233-250):

```tsx
          {marketplace === "mercado_livre" ? (
            currentProject ? <PricingWorkspace
              projectId={currentProject.id}
              runId={latestRun.id}
              configuredStoreId={currentMarketplaceConfig?.blingStoreId}
              results={workspaceResults}
              competitorProducts={competitorQueue}
            /> : null
          ) : currentProject ? (
            <ShopeePricingTable
              projectId={currentProject.id}
              runId={latestRun.id}
              sellerType={latestRun.sellerType}
              currentSellerType={currentMarketplaceConfig?.sellerType ?? "cnpj"}
              configuredStoreId={currentMarketplaceConfig?.blingStoreId}
              results={results}
            />
          ) : null}
```

por:

```tsx
          {!currentProject ? null : marketplace === "mercado_livre" ? (
            <PricingWorkspace
              projectId={currentProject.id}
              runId={latestRun.id}
              configuredStoreId={currentMarketplaceConfig?.blingStoreId}
              results={workspaceResults}
              competitorProducts={competitorQueue}
            />
          ) : marketplace === "shopee" ? (
            <ShopeePricingTable
              projectId={currentProject.id}
              runId={latestRun.id}
              sellerType={latestRun.sellerType}
              currentSellerType={currentMarketplaceConfig?.sellerType ?? "cnpj"}
              configuredStoreId={currentMarketplaceConfig?.blingStoreId}
              results={results}
            />
          ) : (
            <TikTokPricingTable
              projectId={currentProject.id}
              runId={latestRun.id}
              configuredStoreId={currentMarketplaceConfig?.blingStoreId}
              results={results as unknown as TikTokPricingTableResult[]}
            />
          )}
```

- [ ] **Step 9: Ajustar a mensagem de "ainda não há rodada"**

Troque (linha 254):

```tsx
          Ainda não há uma rodada {marketplace === "shopee" ? "Shopee" : "do Mercado Livre"}. Defina as regras acima e gere a primeira precificação deste projeto.
```

por:

```tsx
          Ainda não há uma rodada {marketplace === "shopee" ? "Shopee" : marketplace === "tiktok" ? "TikTok Shop" : "do Mercado Livre"}. Defina as regras acima e gere a primeira precificação deste projeto.
```

- [ ] **Step 10: Rodar `npx tsc --noEmit`**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 11: Rodar a suíte inteira**

Run: `npx vitest run`
Expected: todos os testes (existentes + os criados nas Tasks 1-5) passando, incluindo `tests/pricing-marketplace-ui.test.ts` (que renderiza `PricingPage`/`PricingMarketplaceTabs` — confirma que a mudança de tipo `PricingMarketplace` não quebrou nada lá).

- [ ] **Step 12: Commit**

```bash
git add components/PricingMarketplaceTabs.tsx app/precificacao/page.tsx
git commit -m "feat(pricing): ligar a aba TikTok Shop na tela de precificacao"
```

---

### Task 9: Verificação manual no navegador + fechamento

**Files:** nenhum arquivo novo — só verificação.

**Interfaces:** N/A.

- [ ] **Step 1: Subir o servidor local**

Run: `nohup npm run dev > /tmp/nextdev-tiktok.log 2>&1 &` (ou reaproveitar um servidor já rodando, checando antes com `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/health`).

- [ ] **Step 2: Configurar o canal TikTok Shop de um projeto real (Mega10, já usado nas sessões anteriores) via UI**

Abrir `/precificacao?marketplace=tiktok`, confirmar que a aba "TikTok Shop" aparece e que o painel "Regras desta rodada" carrega sem erro. Usar o componente `BlingPricePublisher` (seção "Publicar preços aprovados") pra selecionar o canal "Loja TikTok Shop - 01" (já confirmado existente em `/canais-venda` nesta mesma sessão) e salvar.

- [ ] **Step 3: Gerar precificação TikTok Shop**

Preencher margem 20%, clicar "Gerar precificação TikTok Shop". Confirmar que a tabela aparece com custo/preço/taxas/margem calculados, e que produtos sem custo aparecem com status de erro em vez de sumir (mesmo comportamento validado pra Shopee nesta sessão).

- [ ] **Step 4: Editar custo inline e confirmar recálculo**

Editar o campo "Custo" de uma linha, sair do campo (blur), confirmar que a linha recalcula margem/lucro na hora e que o valor persiste depois de um reload da página (mesmo teste feito pra Shopee e ML nesta sessão).

- [ ] **Step 5: Aprovar um preço e confirmar que não quebra (valida a Task 3/4 de verdade, não só em teste mockado)**

Clicar "Aprovar preço" numa linha. Confirmar resposta de sucesso (sem o erro "Marketplace da rodada inválido." que aconteceria se a Task 3 não tivesse sido aplicada corretamente) e que o botão vira "Retirar aprovação".

- [ ] **Step 6: Rodar a suíte completa e checagem de tipos uma última vez**

Run: `npx vitest run && npx tsc --noEmit`
Expected: tudo passando, sem erros.

- [ ] **Step 7: Push**

```bash
git push origin main
```

(Só executar se o usuário pedir explicitamente — não fazer push automaticamente ao concluir o plano.)

---

## Self-Review

**Cobertura da spec:**
- Comissão por faixa de preço (10%+R$4 / 6%+R$6) → Task 1.
- Taxa de envio 6%/teto R$50 sempre aplicada → Task 1 (`shippingServiceFeeCents`).
- Custo residual de frete fora de escopo → não implementado em nenhuma task (confirmado).
- Promoção comissão zero fora de escopo → não implementado em nenhuma task (confirmado).
- Geração em lote com "custo ausente vira erro" → Task 2.
- Aprovação de preço funcionando pra TikTok (achado crítico durante a investigação do código, não estava no pedido original) → Tasks 3 e 4.
- Configuração de canal Bling → Task 5 (mudança mínima, componente de seleção já genérico).
- UI (tabela + painel + aba) → Tasks 6, 7, 8.
- Verificação end-to-end → Task 9.

**Placeholder scan:** nenhum "TBD"/"similar to Task N"/instrução vaga — todo step tem código completo ou instrução de find-and-replace com o texto exato antes/depois.

**Consistência de tipos:** `TikTokScenario.shippingServiceFeeCents` (Task 1) é usado do mesmo jeito em `generate-tiktok-prices/route.ts` (`scenario.shippingServiceFeeCents`, Task 2), em `buildTikTokCalculation` (`scenario.shippingServiceFeeCents`, Task 3) e em `TikTokPricingTable.tsx` (via `result.shippingCostAmount`, que é o campo persistido a partir de `scenario.shippingServiceFeeCents` — nome diferente de propósito, é o mesmo padrão que a Shopee já usa entre `sellerShippingCostCents` na lib e `shippingCostAmount` no banco/tabela). `TikTokFeeBreakdown.totalFeeCents` NÃO inclui a taxa de envio (fica em `scenario.shippingServiceFeeCents`, separado) — replicado corretamente em todos os 3 lugares que montam `totalDeductionsCents`/`totalFeeCents` (lib, rota de geração via `rawMarketplaceFee`, e `persistedPresentation` na tabela, que soma `shippingCostAmount` separadamente — igual a Shopee).

**Escopo:** uma única feature coesa (marketplace novo ponta a ponta), não precisa de decomposição em specs separadas — as 9 tasks já são o particionamento natural (lib pura → rota → infraestrutura compartilhada → UI → verificação).
