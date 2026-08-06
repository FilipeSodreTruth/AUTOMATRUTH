# Modo "valor desejado" na precificação manual - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redefinir "modo manual" da precificação (Mercado Livre, TikTok Shop, Shopee, e planilha avulsa) pra o usuário digitar quanto quer **receber líquido** ("quero receber 44 reais"), e o sistema resolver o preço de venda que atinge esse valor — em vez de hoje, onde o usuário digita o preço de venda final e o sistema só calcula taxas a partir dele. Junto: corrige um bug que bloqueia confirmação de categoria ML quando o produto não tem custo.

**Architecture:** Cada motor de cálculo ganha uma função irmã de "resolver preço a partir de um valor líquido alvo", ao lado da função existente de "resolver preço a partir de uma margem alvo" — mesma estrutura de busca/convergência, critério de parada diferente. Pro ML (`lib/ml-pricing-scenarios.ts`), o loop de convergência de ponto fixo existente (`calculateMlPricingScenario`) é generalizado num núcleo compartilhado parametrizável; `calculateMlPricingScenario` (margem) vira um wrapper fino sobre esse núcleo, e uma nova função `calculateMlPricingScenarioForReceivable` é outro wrapper fino, mesma estrutura, mesmo custo de manutenção único. Pro TikTok/Shopee (fórmulas puras, sem chamada externa), a busca por faixa de preço + inequação linear fechada já usada pra margem (`findMinimumTikTokPrice`/`findMinimumShopeePrice`) ganha uma função irmã (`findTikTokPriceForReceivable`/`findShopeePriceForReceivable`) com a inequação re-derivada pro alvo de recebível (mais simples que a de margem, por não envolver razão lucro/preço). As 3 rotas de geração e a rota de confirmação de categoria ML passam a usar essas novas funções; a UI troca "Preço manual" por "Valor desejado (líquido)"; a planilha avulsa (só ML) ganha o mesmo toggle, reaproveitando `calculateMlPricingScenarioForReceivable` dentro de `lib/pricing-engine.ts`.

**Tech Stack:** Next.js App Router (route handlers + client components), TypeScript, Vitest.

## Global Constraints

- O modo manual é **totalmente redefinido** — não existe mais um jeito de digitar o preço de venda final diretamente na etapa de geração. Sem coexistência com o comportamento antigo.
- A tabela de resultado pós-geração (TikTok/Shopee/ML) **não muda** — continua editando o preço de venda ao vivo, exatamente como hoje.
- Vale pros 3 marketplaces (ML, TikTok, Shopee) e pra planilha avulsa (só ML, único marketplace que esse fluxo suporta).
- Custo continua **totalmente opcional** no modo valor desejado — nunca é usado no cálculo do preço, só (quando presente) pra mostrar lucro/margem informativos.
- Quando o alvo não é atingível, o produto vira `status: "error"` na rodada com mensagem clara — mesmo padrão já usado hoje pro modo margem quando a convergência falha.
- Reconfirmação de categoria em resultado de modo "valor desejado": recalcula taxas pra nova categoria **mantendo o preço já gerado** — não re-resolve pra bater de novo com o valor líquido original. Sem migration nova.
- Campos de payload/wire (`manualPrices`, `mode: "manual"`) **não mudam de nome** — só o que representam muda. Nomes internos de variável/função também não precisam mudar, exceto onde a clareza pede (indicado em cada task).
- Texto de UI "Preço manual" vira exatamente **"Valor desejado (líquido)"**; toggle "Por preço manual" vira exatamente **"Por valor desejado"**; mensagens de validação "Preço manual inválido para..."/"Nenhum preço manual válido informado." viram **"Valor desejado inválido para..."**/**"Nenhum valor desejado válido informado."**.
- Coluna nova na planilha avulsa: **`"Valor Líquido Desejado"`** (Title Case, seguindo a convenção das colunas existentes desse fluxo).
- Sem teste de componente `.tsx` dedicado (sem infraestrutura no repo, decisão já tomada em sessão anterior) — cobertura de UI vem de `tests/pricing-marketplace-ui.test.ts` (já existe, precisa de atualização de texto) e `tsc --noEmit`.

---

### Task 1: `lib/ml-pricing-scenarios.ts` — generalizar o núcleo de convergência, criar `calculateMlPricingScenarioForReceivable`

**Files:**
- Modify: `lib/ml-pricing-scenarios.ts` (todo o arquivo — 305 linhas hoje)
- Test: `tests/ml-pricing-scenarios.test.ts` (já existe, 15 testes — NENHUM pode quebrar; novos testes vão no final do describe existente)

**Interfaces:**
- Consumes: `quoteOfficialMlScenario` (`@/lib/ml-official-pricing-quote`, já existe, não muda).
- Produces: `calculateMlPricingScenario(input: MlSuggestedPriceInput): Promise<CalculatedMlPricingScenario>` (assinatura pública **idêntica** à de hoje — regressão). `export type MlReceivableTargetInput = Omit<MlPriceEvaluationInput, "price"> & { initialPrice: number; desiredNetReceivable: number }`. `calculateMlPricingScenarioForReceivable(input: MlReceivableTargetInput): Promise<CalculatedMlPricingScenario>` (nova função pública, mesma forma de retorno de `calculateMlPricingScenario`).

- [ ] **Step 1: Ler o arquivo atual e os 15 testes existentes**

Leia `lib/ml-pricing-scenarios.ts` e `tests/ml-pricing-scenarios.test.ts` por completo antes de mexer — a generalização do Step 3 precisa preservar o comportamento exato de `calculateMlPricingScenario` que esses 15 testes já travam (ciclo de preço, convergência lenta >10 chamadas, piso de margem arredondado, categoria/dimensões ausentes, etc.).

- [ ] **Step 2: Escrever o teste que falha para `calculateMlPricingScenarioForReceivable`**

Adicione ao final do `describe("motor financeiro com cotacao oficial", ...)` em `tests/ml-pricing-scenarios.test.ts` (reaproveitando `quote()`/`base()` já definidos no topo do arquivo):

```ts
  it("resolve o preco minimo que atinge o valor liquido desejado (convergencia)", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number; listingTypeId: string; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
          shippingCostAmount: 10
        })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: true
      }),
      initialPrice: 200,
      desiredNetReceivable: 134
    } as never);

    expect(scenario).toMatchObject({
      quoteConfidence: "official",
      suggestedPrice: 160,
      netReceivable: 134
    });
    expect(quoteOfficialMlScenario.mock.calls.length).toBeGreaterThan(1);
  });

  it("nao inventa recebivel menor que o alvo por causa de arredondamento (protege o piso)", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 1.67, shippingCostAmount: 0 })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 14.51,
      desiredNetReceivable: 12.84
    } as never);

    expect(scenario.suggestedPrice).not.toBeNull();
    expect(scenario.netReceivable).toBeGreaterThanOrEqual(12.84);
  });

  it("detecta ciclo de preco e para sem expor um recebivel falso", async () => {
    // Mesmo degrau de frete em R$200 usado no teste equivalente de margem -
    // faz o preco alternar pra sempre entre R$120 e R$220.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({
          saleFeeAmount: 20,
          shippingCostAmount: input.price >= 200 ? 0 : 100
        })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 200,
      desiredNetReceivable: 500
    } as never);

    expect(scenario).toMatchObject({
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      netReceivable: null
    });
    expect(scenario.missingContext).toContain("ciclo de preco");
  });

  it("nao cota nem resolve recebivel para uma categoria em branco", async () => {
    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({ categoryId: " " }),
      initialPrice: 200,
      desiredNetReceivable: 100
    } as never);

    expect(quoteOfficialMlScenario).not.toHaveBeenCalled();
    expect(scenario).toMatchObject({
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      netReceivable: null
    });
    expect(scenario.missingContext).toContain("categoria");
  });
```

- [ ] **Step 3: Rodar e confirmar que os 4 testes novos falham, os 15 antigos continuam passando**

Run: `npx vitest run tests/ml-pricing-scenarios.test.ts`
Expected: 15 PASS (existentes), 4 FAIL (`calculateMlPricingScenarioForReceivable is not a function`).

- [ ] **Step 4: Generalizar o núcleo de convergência**

Em `lib/ml-pricing-scenarios.ts`, troque o bloco de tipos (linhas 13-32):

```ts
export type MlPriceEvaluationInput = {
  categoryId: string;
  listingTypeId: ListingTypeId;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  // Cotacao de frete reaproveitada (dimensoes iguais a rodada anterior, <24h)
  // - pula shipping_options/free em toda iteracao da convergencia.
  pinnedShipping?: CachedShippingQuote | null;
};

export type MlSuggestedPriceInput = Omit<MlPriceEvaluationInput, "price"> & {
  initialPrice: number;
  desiredMarginPercent: number;
};
```

por:

```ts
export type MlPriceEvaluationInput = {
  categoryId: string;
  listingTypeId: ListingTypeId;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  // Cotacao de frete reaproveitada (dimensoes iguais a rodada anterior, <24h)
  // - pula shipping_options/free em toda iteracao da convergencia.
  pinnedShipping?: CachedShippingQuote | null;
};

// Nucleo compartilhado por calculateMlPricingScenario (alvo: margem) e
// calculateMlPricingScenarioForReceivable (alvo: valor liquido) - ambos
// cotam o MESMO preco na mesma API oficial, so o criterio de parada muda.
type MlConvergenceInput = Omit<MlPriceEvaluationInput, "price">;

export type MlSuggestedPriceInput = MlConvergenceInput & {
  initialPrice: number;
  desiredMarginPercent: number;
};

export type MlReceivableTargetInput = MlConvergenceInput & {
  initialPrice: number;
  desiredNetReceivable: number;
};
```

Troque `calculateMlPricingScenario` inteira (linhas 85-159) por:

```ts
export async function calculateMlPricingScenario(
  input: MlSuggestedPriceInput
): Promise<CalculatedMlPricingScenario> {
  return convergeMlPricingScenario(
    input,
    input.initialPrice,
    (price, quote, evaluated) =>
      input.cost +
      quote.saleFeeAmount! +
      quote.shippingCostAmount! +
      evaluated.taxAmount! +
      evaluated.extraFeeAmount! +
      price * input.desiredMarginPercent / 100,
    (evaluated) => meetsDesiredMargin(evaluated, input.desiredMarginPercent),
    (repeatedPrice) =>
      `ciclo de preco detectado (R$ ${repeatedPrice.toFixed(2)} se repete) - ` +
      "a margem desejada nao converge para este produto"
  );
}

// Preco minimo tal que netReceivable >= desiredNetReceivable (o valor
// liquido nunca fica menor que o digitado, so possivelmente um pouco maior
// por causa de arredondamento em centavos - mesmo principio de protecao de
// piso usado pra margem). Custo NAO participa desta formula - o valor
// desejado e o proprio alvo, nao depende de margem sobre custo.
export async function calculateMlPricingScenarioForReceivable(
  input: MlReceivableTargetInput
): Promise<CalculatedMlPricingScenario> {
  return convergeMlPricingScenario(
    input,
    input.initialPrice,
    (price, quote, evaluated) =>
      input.desiredNetReceivable +
      quote.saleFeeAmount! +
      quote.shippingCostAmount! +
      evaluated.taxAmount! +
      evaluated.extraFeeAmount!,
    (evaluated) => meetsDesiredReceivable(evaluated, input.desiredNetReceivable),
    (repeatedPrice) =>
      `ciclo de preco detectado (R$ ${repeatedPrice.toFixed(2)} se repete) - ` +
      "o valor liquido desejado nao converge para este produto"
  );
}

async function convergeMlPricingScenario(
  input: MlConvergenceInput,
  initialPrice: number,
  computeNextPrice: (
    price: number,
    quote: OfficialMlScenarioQuote,
    evaluated: CalculatedMlPricingScenario
  ) => number,
  meetsTarget: (evaluated: CalculatedMlPricingScenario) => boolean,
  cycleDiagnostic: (repeatedPrice: number) => string
): Promise<CalculatedMlPricingScenario> {
  let price = roundMoney(Math.max(initialPrice, 0.01));

  const missingContext = missingInputContext(input);
  if (missingContext) {
    return unavailableWithoutQuote(input, price, missingContext);
  }

  let latest: OfficialMlScenarioQuote | null = null;
  let checkingRoundedFloor = false;
  // So rastreia ciclo na fase de busca do ponto fixo - a fase de subida por
  // centavo so soma, nunca repete um preco, entao nao pode ciclar.
  const seenPriceCents = new Map<number, number>();

  for (let iteration = 0; iteration < MAX_CONVERGENCE_ITERATIONS; iteration++) {
    latest = await quoteOfficialMlScenario({
      categoryId: input.categoryId,
      listingTypeId: input.listingTypeId,
      price,
      buyerFreeShipping: input.buyerFreeShipping,
      dimensions: input.dimensions!,
      sellerReputation: input.sellerReputation,
      pinnedShipping: input.pinnedShipping
    });

    const evaluated = evaluateQuote(latest, input, price);
    if (evaluated.quoteConfidence === "unavailable") {
      return evaluated;
    }

    if (checkingRoundedFloor) {
      if (meetsTarget(evaluated)) {
        return evaluated;
      }
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPrice = roundMoney(computeNextPrice(price, latest, evaluated));

    if (toCents(nextPrice) === toCents(price)) {
      if (meetsTarget(evaluated)) {
        return evaluated;
      }
      checkingRoundedFloor = true;
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPriceCents = toCents(nextPrice);
    if (seenPriceCents.has(nextPriceCents)) {
      return unavailableFromQuote(latest, cycleDiagnostic(nextPrice));
    }
    seenPriceCents.set(toCents(price), iteration);
    price = Math.max(nextPrice, 0.01);
  }

  return unavailableFromQuote(
    latest!,
    `não houve convergência após ${MAX_CONVERGENCE_ITERATIONS} iterações`
  );
}
```

Por fim, adicione a função `meetsDesiredReceivable` logo depois de `meetsDesiredMargin` (perto da linha 284-292 do arquivo original):

```ts
function meetsDesiredReceivable(
  scenario: Pick<CalculatedMlPricingScenario, "netReceivable">,
  desiredNetReceivable: number
) {
  return toCents(scenario.netReceivable!) >= toCents(desiredNetReceivable);
}
```

Não mude mais nada no arquivo — `evaluateMlPriceScenario`, `evaluateMlPriceScenarios`, `evaluateQuote`, `unavailableWithoutQuote`, `unavailableFromQuote`, `appendDiagnostic`, `missingInputContext`, `meetsDesiredMargin`, `roundMoney`, `roundPercent`, `toCents` continuam exatamente como estão.

- [ ] **Step 5: Rodar os testes e confirmar que os 19 (15 antigos + 4 novos) passam**

Run: `npx vitest run tests/ml-pricing-scenarios.test.ts`
Expected: 19 passed (19).

- [ ] **Step 6: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 7: Commit**

```bash
git add lib/ml-pricing-scenarios.ts tests/ml-pricing-scenarios.test.ts
git commit -m "feat(pricing): generaliza convergencia ML, cria calculateMlPricingScenarioForReceivable"
```

---

### Task 2: `lib/ml-pricing-result-matrix.ts` — `receivableMlPricingMatrix`

**Files:**
- Modify: `lib/ml-pricing-result-matrix.ts` (todo o arquivo — 199 linhas hoje)
- Test: novo arquivo `tests/ml-pricing-result-matrix.test.ts` (confirmado: não existe hoje, nenhum teste dedicado a este módulo)

**Interfaces:**
- Consumes: `calculateMlPricingScenarioForReceivable` (Task 1, `@/lib/ml-pricing-scenarios`).
- Produces: `export type MlReceivablePricingMatrixInput = { categoryId: string; initialPrice: number; cost: number; desiredNetReceivable: number; taxPercent: number; extraPercent: number; extraFixedFee: number; dimensions: MlPackageDimensions | null; sellerReputation: UiSellerReputation; selectedListingTypeId: "gold_special" | "gold_pro"; selectedBuyerFreeShipping: boolean; recentShippingQuotes?: Map<string, CachedShippingQuote>; }`. `export async function receivableMlPricingMatrix(input: MlReceivablePricingMatrixInput): Promise<{ scenarios: CalculatedMlPricingScenario[]; selected: CalculatedMlPricingScenario | null; }>` (mesma forma de retorno de `quoteMlPricingMatrix`).

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/ml-pricing-result-matrix.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { quoteOfficialMlScenario } = vi.hoisted(() => ({
  quoteOfficialMlScenario: vi.fn()
}));
vi.mock("@/lib/ml-official-pricing-quote", () => ({ quoteOfficialMlScenario }));

import { receivableMlPricingMatrix } from "@/lib/ml-pricing-result-matrix";

const dimensions = { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 };

function quote(overrides: Record<string, unknown> = {}) {
  return {
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 20,
    percentageFee: 10,
    fixedFeeAmount: 0,
    shippingCostAmount: 10,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: 0,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: JSON.stringify({ source: "fixture" }),
    ...overrides
  };
}

describe("receivableMlPricingMatrix", () => {
  beforeEach(() => {
    quoteOfficialMlScenario.mockReset();
  });

  it("cota as 4 combinacoes listingType x frete e seleciona a preferida", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { listingTypeId: "gold_special" | "gold_pro"; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: input.listingTypeId === "gold_pro" ? 30 : 20
        })
    );

    const matrix = await receivableMlPricingMatrix({
      categoryId: "MLB123",
      initialPrice: 100,
      cost: 0,
      desiredNetReceivable: 70,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      dimensions,
      sellerReputation: "verde",
      selectedListingTypeId: "gold_pro",
      selectedBuyerFreeShipping: false
    });

    expect(matrix.scenarios).toHaveLength(4);
    expect(matrix.selected).toMatchObject({
      listingTypeId: "gold_pro",
      buyerFreeShipping: false
    });
    expect(matrix.selected?.netReceivable).toBeGreaterThanOrEqual(70);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/ml-pricing-result-matrix.test.ts`
Expected: FAIL (`receivableMlPricingMatrix` não existe ainda).

- [ ] **Step 3: Implementar `receivableMlPricingMatrix`**

Em `lib/ml-pricing-result-matrix.ts`, adicione o import de `calculateMlPricingScenarioForReceivable` (troque o bloco de import existente, linhas 6-10):

```ts
import {
  calculateMlPricingScenario,
  evaluateMlPriceScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
```

por:

```ts
import {
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  evaluateMlPriceScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
```

Depois, logo após a função `quoteMlPricingMatrix` (linhas 89-116), adicione:

```ts
export type MlReceivablePricingMatrixInput = {
  categoryId: string;
  initialPrice: number;
  cost: number;
  desiredNetReceivable: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
  selectedBuyerFreeShipping: boolean;
  recentShippingQuotes?: Map<string, CachedShippingQuote>;
};

export async function receivableMlPricingMatrix(
  input: MlReceivablePricingMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const {
    selectedListingTypeId,
    selectedBuyerFreeShipping,
    recentShippingQuotes,
    ...scenarioInput
  } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      calculateMlPricingScenarioForReceivable({
        ...scenarioInput,
        ...combination,
        pinnedShipping: recentShippingQuotes?.get(
          pinnedShippingKey(combination.listingTypeId, combination.buyerFreeShipping)
        )
      })
    )
  );
  return {
    scenarios,
    selected: selectPreferredScenario(scenarios, selectedListingTypeId, selectedBuyerFreeShipping)
  };
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/ml-pricing-result-matrix.test.ts`
Expected: PASS.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/ml-pricing-result-matrix.ts tests/ml-pricing-result-matrix.test.ts
git commit -m "feat(pricing): receivableMlPricingMatrix - cota as 4 combinacoes por valor desejado"
```

---

### Task 3: `lib/tiktok-pricing.ts` — `findTikTokPriceForReceivable`

**Files:**
- Modify: `lib/tiktok-pricing.ts`
- Test: `tests/tiktok-pricing.test.ts` (já existe, começa com `import { describe, expect, it } from "vitest"; import { TIKTOK_POLICY_VERSION, calculateTikTokFees, evaluateTikTokPrice, findMinimumTikTokPrice } from "@/lib/tiktok-pricing";` — adicione `findTikTokPriceForReceivable` a esse import e acrescente o `describe` novo no final do arquivo)

**Interfaces:**
- Consumes: nada novo (fórmulas puras já existentes no arquivo: `calculateTikTokFees`, `evaluateTikTokPrice`).
- Produces: `export type TikTokReceivableTargetInput = Omit<TikTokScenarioInput, "priceCents"> & { desiredNetReceivableCents: number; minimumPriceCents?: number }`. `export function findTikTokPriceForReceivable(input: TikTokReceivableTargetInput): TikTokScenario` (mesma forma de retorno de `findMinimumTikTokPrice`, lança `RangeError` quando inatingível).

**Nota importante sobre a fórmula**: diferente da margem (que envolve a razão lucro/preço, não-linear), o recebível é uma função **linear** do preço dentro de cada faixa de taxa — mais simples de resolver, mas a derivação abaixo ainda precisa da mesma técnica de "cota de erro de arredondamento" que `findMinimumTikTokPrice` já usa (nunca assuma monotonicidade direta - o comentário em `SHIPPING_CAP_ENGAGE_CENTS` já explica por quê: múltiplos termos arredondados separadamente podem, juntos, fazer o recebível cair momentaneamente mesmo com o preço subindo 1 centavo). Por segurança extra (a álgebra abaixo não foi validada rodando código, só derivada à mão), a janela de busca inclui uma margem de segurança de alguns centavos pra cada lado — isso NUNCA compromete a correção do resultado final (o scan dentro da janela sempre confirma com o cálculo exato via `evaluateTikTokPrice`, nunca confia só na fórmula aproximada), só protege contra a janela ser estreita demais e perder o preço mínimo verdadeiro.

- [ ] **Step 1: Escrever os testes que falham**

Em `tests/tiktok-pricing.test.ts`, troque o import do topo do arquivo:

```ts
import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice
} from "@/lib/tiktok-pricing";
```

por:

```ts
import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice,
  findTikTokPriceForReceivable
} from "@/lib/tiktok-pricing";
```

Depois, adicione ao final do arquivo (não crie um arquivo novo — este já existe):

```ts
describe("findTikTokPriceForReceivable", () => {
  it("resolve o menor preco cujo recebivel liquido atinge o alvo (faixa baixa, <R$50)", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 2_000
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(2_000);
    // Minimalidade: um centavo a menos de preco NAO deveria atingir o alvo -
    // trava que a busca acha o MENOR preco, nao so um preco qualquer que serve.
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(2_000);
  });

  it("resolve na faixa alta (>=R$50, comissao 6%+R$6) e bate com o motor puro", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 8_000
    });

    const reevaluated = evaluateTikTokPrice({
      priceCents: scenario.priceCents,
      costCents: 0
    });
    expect(reevaluated.netReceivableCents).toBe(scenario.netReceivableCents);
    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(8_000);
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(8_000);
  });

  it("considera imposto e taxa extra no calculo do recebivel", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 5_000,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 100
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(5_000);
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 100
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(5_000);
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 500,
      minimumPriceCents: 3_000
    });

    expect(scenario.priceCents).toBeGreaterThanOrEqual(3_000);
  });

  it("varre varios alvos representativos nas 3 faixas e sempre confirma minimalidade", () => {
    const targets = [500, 1_500, 4_000, 4_900, 5_000, 6_000, 50_000, 83_000, 84_000, 100_000];
    for (const target of targets) {
      const scenario = findTikTokPriceForReceivable({
        costCents: 0,
        desiredNetReceivableCents: target
      });
      expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(target);
      const oneCentLess = evaluateTikTokPrice({
        priceCents: scenario.priceCents - 1,
        costCents: 0
      });
      expect(oneCentLess.netReceivableCents).toBeLessThan(target);
    }
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: FAIL (`findTikTokPriceForReceivable` não existe).

- [ ] **Step 3: Implementar `findTikTokPriceForReceivable`**

Em `lib/tiktok-pricing.ts`, adicione logo depois de `findMinimumTikTokPrice` e antes do comentário de `proportionalRatesAt` (depois da linha 156, `}`):

```ts
export type TikTokReceivableTargetInput = Omit<TikTokScenarioInput, "priceCents"> & {
  desiredNetReceivableCents: number;
  minimumPriceCents?: number;
};

// Folga de seguranca (centavos) somada aos dois lados da janela de busca -
// protege contra erro de arredondamento combinado entre multiplos termos
// arredondados separadamente. So custa mais algumas iteracoes de
// scanForCandidateReceivable por chamada - calculo puro em memoria, sem
// rede. O scan sempre confirma com evaluateTikTokPrice (calculo exato),
// entao a folga nunca compromete a correcao, so a robustez da janela.
const RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS = 5;

// Preco minimo tal que netReceivableCents >= desiredNetReceivableCents.
// Recebivel e funcao LINEAR do preco dentro de uma faixa (diferente de
// margem, que envolve razao lucro/preco) - mais simples de inverter, mas
// ainda precisa da mesma tecnica de janela com cota de erro de
// arredondamento que findMinimumTikTokPrice usa (nunca assume
// monotonicidade direta - ver comentario de SHIPPING_CAP_ENGAGE_CENTS).
export function findTikTokPriceForReceivable(
  input: TikTokReceivableTargetInput
): TikTokScenario {
  validateReceivableTargetInput(input);

  const minimumPriceCents = Math.max(input.minimumPriceCents ?? 1, 1);
  for (const band of SEARCH_BANDS) {
    const low = Math.max(band.minimum, minimumPriceCents);
    const high = band.maximum;
    if (low > high) continue;

    const candidate = findCandidateInBandForReceivable(input, low, high);
    if (candidate) return candidate;
  }

  throw new RangeError(
    `Valor liquido desejado de ${input.desiredNetReceivableCents} centavos ` +
    `inalcancavel ate ${MAX_MARKETPLACE_PRICE_CENTS} centavos`
  );
}

function findCandidateInBandForReceivable(
  input: TikTokReceivableTargetInput,
  bandLow: number,
  bandHigh: number
): TikTokScenario | null {
  const rates = proportionalRatesAt(input, bandLow);
  const roundingTerms = rates.filter((rate) => rate !== 0).length;
  const totalRateBps = rates.reduce((sum, rate) => sum + rate, 0);
  const constantCentsWithoutCost = constantDeductionsAt(input, bandLow) - input.costCents;
  const denominator = BASIS_POINTS_SCALE - totalRateBps;

  // Taxas somadas consomem 100% ou mais do preco nesta faixa - nenhum preco
  // aqui atinge um recebivel positivo.
  if (denominator <= 0) return null;

  const numeratorBase = 2 * BASIS_POINTS_SCALE *
    (input.desiredNetReceivableCents + constantCentsWithoutCost);
  const roundingSpread = BASIS_POINTS_SCALE * roundingTerms;
  const doubleDenominator = 2 * denominator;

  const rawStart = Math.ceil((numeratorBase - roundingSpread) / doubleDenominator);
  const rawSufficient = Math.ceil((numeratorBase + roundingSpread) / doubleDenominator);

  const scanStart = Math.max(bandLow, rawStart - RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS);
  const scanEnd = Math.min(
    bandHigh,
    Math.max(rawStart, rawSufficient) + RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS
  );
  if (scanStart > scanEnd) return null;

  return scanForCandidateReceivable(input, scanStart, scanEnd);
}

function scanForCandidateReceivable(
  input: TikTokReceivableTargetInput,
  scanStart: number,
  scanEnd: number
): TikTokScenario | null {
  for (let priceCents = scanStart; priceCents <= scanEnd; priceCents++) {
    const scenario = evaluateReceivableAt(input, priceCents);
    if (meetsReceivableTarget(scenario, input)) return scenario;
  }
  return null;
}

function evaluateReceivableAt(
  input: TikTokReceivableTargetInput,
  priceCents: number
): TikTokScenario {
  return evaluateTikTokPrice({
    priceCents,
    costCents: input.costCents,
    taxBps: input.taxBps,
    extraPercentBps: input.extraPercentBps,
    extraFixedCents: input.extraFixedCents
  });
}

function meetsReceivableTarget(
  scenario: TikTokScenario,
  input: TikTokReceivableTargetInput
): boolean {
  return scenario.netReceivableCents >= input.desiredNetReceivableCents;
}

function validateReceivableTargetInput(input: TikTokReceivableTargetInput): void {
  validateScenarioInput({ ...input, priceCents: 1 });
  if (
    !Number.isSafeInteger(input.desiredNetReceivableCents) ||
    input.desiredNetReceivableCents <= 0
  ) {
    throw new RangeError("desiredNetReceivableCents deve ser um inteiro positivo");
  }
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

- [ ] **Step 4: Rodar e confirmar que os testes passam**

Run: `npx vitest run tests/tiktok-pricing.test.ts`
Expected: todos passam, incluindo os 5 novos.

Se algum teste falhar com "not found in any band" (a busca não achou candidato em nenhuma faixa), a causa mais provável é a janela de segurança sendo pequena demais pra esse caso específico — aumente `RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS` (ex.: de 5 pra 20) e rode de novo antes de investigar mais fundo. Isso é seguro (só custa mais iterações de scan, nunca compromete corretude) e resolve a maioria dos casos de janela estreita.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/tiktok-pricing.ts tests/tiktok-pricing.test.ts
git commit -m "feat(pricing): findTikTokPriceForReceivable - resolve preco por valor liquido desejado"
```

---

### Task 4: `lib/shopee-pricing.ts` — `findShopeePriceForReceivable`

**Files:**
- Modify: `lib/shopee-pricing.ts`
- Test: `tests/shopee-pricing.test.ts` (já existe, começa com `import { describe, expect, it } from "vitest"; import { MAX_MARKETPLACE_PRICE_CENTS, calculateMarginBps, roundBasisPointsAmount } from "@/lib/marketplace-pricing"; import { SHOPEE_POLICY_VERSION, calculateShopeeFees, evaluateShopeePrice, findMinimumShopeePrice } from "@/lib/shopee-pricing";` — adicione `findShopeePriceForReceivable` a esse segundo import e acrescente o `describe` novo no final do arquivo)

**Interfaces:**
- Consumes: nada novo (fórmulas puras já existentes: `calculateShopeeFees`, `evaluateShopeePrice`).
- Produces: `export type ShopeeReceivableTargetInput = Omit<ShopeeScenarioInput, "priceCents"> & { desiredNetReceivableCents: number; minimumPriceCents?: number }`. `export function findShopeePriceForReceivable(input: ShopeeReceivableTargetInput): ShopeeScenario`.

Mesma técnica da Task 3 (linear no preço dentro de cada faixa, janela com cota de erro de arredondamento + margem de segurança, scan exato via `evaluateShopeePrice`). Shopee tem faixas de taxa e termos extras diferentes do TikTok (`cpfExtraCents` pra vendedor `cpf_over_450`, `sellerShippingCostCents`) — a estrutura de `constantDeductionsAt`/`proportionalRatesAt` já existentes no arquivo já contabilizam isso; a versão "sem custo" só subtrai `costCents` do resultado de `constantDeductionsAt`, igual à Task 3.

- [ ] **Step 1: Escrever os testes que falham**

Em `tests/shopee-pricing.test.ts`, troque o import de `@/lib/shopee-pricing` do topo do arquivo:

```ts
import {
  SHOPEE_POLICY_VERSION,
  calculateShopeeFees,
  evaluateShopeePrice,
  findMinimumShopeePrice
} from "@/lib/shopee-pricing";
```

por:

```ts
import {
  SHOPEE_POLICY_VERSION,
  calculateShopeeFees,
  evaluateShopeePrice,
  findMinimumShopeePrice,
  findShopeePriceForReceivable
} from "@/lib/shopee-pricing";
```

Depois, adicione ao final do arquivo (não crie um arquivo novo — este já existe):

```ts
describe("findShopeePriceForReceivable", () => {
  it("resolve o menor preco cujo recebivel liquido atinge o alvo (cnpj)", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cnpj",
      desiredNetReceivableCents: 5_000
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(5_000);
    const oneCentLess = evaluateShopeePrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      sellerType: "cnpj"
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(5_000);
  });

  it("considera frete do vendedor e taxa extra do cpf_over_450 no calculo", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cpf_over_450",
      desiredNetReceivableCents: 3_000,
      sellerShippingCostCents: 500
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(3_000);
    const oneCentLess = evaluateShopeePrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      sellerType: "cpf_over_450",
      sellerShippingCostCents: 500
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(3_000);
  });

  it("varre varios alvos representativos nas 6 faixas e sempre confirma minimalidade", () => {
    const targets = [300, 700, 1_000, 1_500, 5_000, 7_500, 9_000, 15_000, 25_000, 50_000];
    for (const target of targets) {
      const scenario = findShopeePriceForReceivable({
        costCents: 0,
        sellerType: "cnpj",
        desiredNetReceivableCents: target
      });
      expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(target);
      const oneCentLess = evaluateShopeePrice({
        priceCents: scenario.priceCents - 1,
        costCents: 0,
        sellerType: "cnpj"
      });
      expect(oneCentLess.netReceivableCents).toBeLessThan(target);
    }
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cnpj",
      desiredNetReceivableCents: 200,
      minimumPriceCents: 2_000
    });

    expect(scenario.priceCents).toBeGreaterThanOrEqual(2_000);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/shopee-pricing.test.ts`
Expected: FAIL (`findShopeePriceForReceivable` não existe).

- [ ] **Step 3: Implementar `findShopeePriceForReceivable`**

Em `lib/shopee-pricing.ts`, adicione logo depois de `findMinimumShopeePrice` e `findFirstCandidateUpTo` (depois da linha 187, `}`):

```ts
export type ShopeeReceivableTargetInput = Omit<ShopeeScenarioInput, "priceCents"> & {
  desiredNetReceivableCents: number;
  minimumPriceCents?: number;
};

// Mesma folga de seguranca e mesmo raciocinio de lib/tiktok-pricing.ts -
// protege a janela de busca contra erro de arredondamento combinado entre
// multiplos termos, sem nunca comprometer a correcao (scan sempre confirma
// via evaluateShopeePrice).
const RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS = 5;

// Preco minimo tal que netReceivableCents >= desiredNetReceivableCents.
// Mesma tecnica de lib/tiktok-pricing.ts:findTikTokPriceForReceivable -
// recebivel e linear no preco dentro de cada faixa, resolve por janela com
// cota de erro de arredondamento + scan exato.
export function findShopeePriceForReceivable(
  input: ShopeeReceivableTargetInput
): ShopeeScenario {
  validateReceivableTargetInput(input);

  const minimumPriceCents = Math.max(input.minimumPriceCents ?? 1, 1);
  let upperBound = minimumPriceCents;
  while (true) {
    const candidate = findFirstReceivableCandidateUpTo(
      input,
      minimumPriceCents,
      upperBound
    );
    if (candidate) return candidate;

    if (upperBound === MAX_MARKETPLACE_PRICE_CENTS) {
      throw new RangeError(
        `Valor liquido desejado de ${input.desiredNetReceivableCents} centavos ` +
        `inalcancavel ate ${MAX_MARKETPLACE_PRICE_CENTS} centavos`
      );
    }
    upperBound = Math.min(MAX_MARKETPLACE_PRICE_CENTS, upperBound * 2);
  }
}

function findFirstReceivableCandidateUpTo(
  input: ShopeeReceivableTargetInput,
  minimumPriceCents: number,
  upperBound: number
): ShopeeScenario | null {
  for (const band of SEARCH_BANDS) {
    const low = Math.max(band.minimum, minimumPriceCents);
    const high = Math.min(band.maximum, upperBound);
    if (low > high) continue;

    const candidate = findCandidateInBandForReceivable(input, low, high);
    if (candidate) return candidate;
  }
  return null;
}

function findCandidateInBandForReceivable(
  input: ShopeeReceivableTargetInput,
  bandLow: number,
  bandHigh: number
): ShopeeScenario | null {
  const rates = proportionalRatesAt(input, bandLow);
  const roundingTerms = rates.filter((rate) => rate !== 0).length;
  const totalRateBps = rates.reduce((sum, rate) => sum + rate, 0);
  const constantCentsWithoutCost = constantDeductionsAt(input, bandLow) - input.costCents;
  const denominator = BASIS_POINTS_SCALE - totalRateBps;

  if (denominator <= 0) return null;

  const numeratorBase = 2 * BASIS_POINTS_SCALE *
    (input.desiredNetReceivableCents + constantCentsWithoutCost);
  const roundingSpread = BASIS_POINTS_SCALE * roundingTerms;
  const doubleDenominator = 2 * denominator;

  const rawStart = Math.ceil((numeratorBase - roundingSpread) / doubleDenominator);
  const rawSufficient = Math.ceil((numeratorBase + roundingSpread) / doubleDenominator);

  const scanStart = Math.max(bandLow, rawStart - RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS);
  const scanEnd = Math.min(
    bandHigh,
    Math.max(rawStart, rawSufficient) + RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS
  );
  if (scanStart > scanEnd) return null;

  return scanForCandidateReceivable(input, scanStart, scanEnd);
}

function scanForCandidateReceivable(
  input: ShopeeReceivableTargetInput,
  scanStart: number,
  scanEnd: number
): ShopeeScenario | null {
  for (let priceCents = scanStart; priceCents <= scanEnd; priceCents++) {
    const scenario = evaluateReceivableAt(input, priceCents);
    if (meetsReceivableTarget(scenario, input)) return scenario;
  }
  return null;
}

function evaluateReceivableAt(
  input: ShopeeReceivableTargetInput,
  priceCents: number
): ShopeeScenario {
  return evaluateShopeePrice({
    priceCents,
    costCents: input.costCents,
    sellerType: input.sellerType,
    taxBps: input.taxBps,
    extraPercentBps: input.extraPercentBps,
    extraFixedCents: input.extraFixedCents,
    sellerShippingCostCents: input.sellerShippingCostCents
  });
}

function meetsReceivableTarget(
  scenario: ShopeeScenario,
  input: ShopeeReceivableTargetInput
): boolean {
  return scenario.netReceivableCents >= input.desiredNetReceivableCents;
}

function validateReceivableTargetInput(input: ShopeeReceivableTargetInput): void {
  validateScenarioInput({ ...input, priceCents: 1 });
  if (
    !Number.isSafeInteger(input.desiredNetReceivableCents) ||
    input.desiredNetReceivableCents <= 0
  ) {
    throw new RangeError("desiredNetReceivableCents deve ser um inteiro positivo");
  }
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

- [ ] **Step 4: Rodar e confirmar que os testes passam**

Run: `npx vitest run tests/shopee-pricing.test.ts`
Expected: todos passam, incluindo os 4 novos. Mesma orientação da Task 3 se algum "not found in any band": aumente `RECEIVABLE_SEARCH_SAFETY_MARGIN_CENTS`.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/shopee-pricing.ts tests/shopee-pricing.test.ts
git commit -m "feat(pricing): findShopeePriceForReceivable - resolve preco por valor liquido desejado"
```

---

### Task 5: `generate-ml-prices/route.ts` — branch manual usa `receivableMlPricingMatrix`

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts` (bloco de `matrix`, hoje linhas ~277-308)
- Test: `tests/generate-ml-prices-route.test.ts` (já existe)

**Interfaces:**
- Consumes: `receivableMlPricingMatrix` (Task 2, `@/lib/ml-pricing-result-matrix`).
- Produces: nenhuma interface nova — o campo `manualPrices`/`manualPrice` no payload passa a significar "valor líquido desejado" em vez de "preço final".

**Contexto do arquivo de teste** (confirmado lendo o arquivo por completo): `tests/generate-ml-prices-route.test.ts` usa `usuario`/`projeto`/`req()`/`findUnique`/`findMany` (NÃO `user`/`project`/`request()`/`projectFindUnique`/`productFindMany` — nomes usados em outros arquivos de teste desta sessão, não neste). O módulo `@/lib/ml-pricing-scenarios` já é mockado **por inteiro** (sem `importActual`) neste arquivo:

```ts
const { calculateMlPricingScenario, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario, evaluateMlPriceScenario }));
```

`evaluateMlPricingMatrix`/`quoteMlPricingMatrix` (de `@/lib/ml-pricing-result-matrix`) NÃO são mockados — rodam de verdade, chamando por baixo dos panos as duas funções acima (que são mockadas). Isso significa que `receivableMlPricingMatrix` (Task 2) também vai rodar de verdade nesse arquivo de teste, chamando a NOVA função `calculateMlPricingScenarioForReceivable` — que **precisa ser adicionada a esse mock**, senão qualquer teste que passe por esse caminho quebra com "not a function".

Há um teste existente, `"modo manual usa o preco informado em vez de resolver pela margem"` (linha ~857), que asserta o comportamento ANTIGO que este task substitui (`evaluateMlPriceScenario` chamado com `price: 79.9`, `suggestedPrice: 79.9` persistido igual ao valor digitado) — esse teste precisa ser REESCRITO, não só "não quebrado", porque sua premissa (valor digitado = preço final) deixa de ser verdade.

- [ ] **Step 1: Adicionar `calculateMlPricingScenarioForReceivable` ao mock existente**

Troque (linhas 43-47):

```ts
const { calculateMlPricingScenario, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario, evaluateMlPriceScenario }));
```

por:

```ts
const { calculateMlPricingScenario, calculateMlPricingScenarioForReceivable, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  calculateMlPricingScenarioForReceivable: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  evaluateMlPriceScenario
}));
```

No `beforeEach` (logo depois do bloco `evaluateMlPriceScenario.mockReset(); evaluateMlPriceScenario.mockImplementation(...)` já existente, linhas ~165-193), adicione:

```ts
  calculateMlPricingScenarioForReceivable.mockReset();
  calculateMlPricingScenarioForReceivable.mockImplementation(async (input: {
    listingTypeId: "gold_special" | "gold_pro";
    buyerFreeShipping: boolean;
    desiredNetReceivable: number;
  }) => ({
    listingTypeId: input.listingTypeId,
    // Preco resolvido cobre o valor desejado + taxa (20) + frete pago (7) -
    // mesmos numeros de taxa/frete ja usados no mock de evaluateMlPriceScenario
    // acima, so aplicados na direcao inversa (resolver preco, nao avaliar).
    suggestedPrice: input.desiredNetReceivable + 20 + 7,
    saleFeeAmount: input.listingTypeId === "gold_special" ? 14 : 20,
    percentageFee: input.listingTypeId === "gold_special" ? 12 : 16,
    fixedFeeAmount: 5,
    shippingCostAmount: input.buyerFreeShipping ? 15 : 7,
    buyerFreeShipping: input.buyerFreeShipping,
    mandatoryFreeShipping: false,
    billableWeightG: 500,
    shippingDiscountRate: input.buyerFreeShipping ? 50 : 0,
    shippingDiscountType: input.buyerFreeShipping ? "optional" : "none",
    shippingPromotedAmount: input.buyerFreeShipping ? 15 : null,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    quoteMetadata: JSON.stringify({ source: "official" }),
    quoteConfidence: "official",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: input.desiredNetReceivable,
    netProfit: input.desiredNetReceivable - 50,
    netMarginPercent: 15
  }));
```

- [ ] **Step 2: Reescrever o teste que fica desatualizado, confirmar que falha**

Troque o teste `"modo manual usa o preco informado em vez de resolver pela margem"` (linha ~857) inteiro:

```ts
  it("modo manual usa o preco informado em vez de resolver pela margem", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(
      req({ mode: "manual", manualPrices: { pr1: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    expect(res.status).toBe(200);
    await waitForRunCompletion();

    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(
      expect.objectContaining({ price: 79.9 })
    );
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 79.9, desiredMarginPercent: null })
    }));
  });
```

por:

```ts
  it("modo manual: valor informado e recebivel desejado - preco resolvido cobre taxas por cima, nao usa o valor como preco final", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(
      req({ mode: "manual", manualPrices: { pr1: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    expect(res.status).toBe(200);
    await waitForRunCompletion();

    expect(calculateMlPricingScenarioForReceivable).toHaveBeenCalledWith(
      expect.objectContaining({ desiredNetReceivable: 79.9 })
    );
    expect(evaluateMlPriceScenario).not.toHaveBeenCalled();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 106.9, desiredMarginPercent: null })
    }));
  });
```

(`106.9` = `79.9 + 20 + 7`, batendo com o mock de `calculateMlPricingScenarioForReceivable` do Step 1.)

- [ ] **Step 3: Rodar e confirmar que falha**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts -t "recebivel desejado"`
Expected: FAIL — a rota ainda chama `evaluateMlPriceScenario` (via `evaluateMlPricingMatrix`), não `calculateMlPricingScenarioForReceivable`; `suggestedPrice` ainda vem `79.9`, não `106.9`.

Rode a suíte inteira do arquivo também (`npx vitest run tests/generate-ml-prices-route.test.ts`) — os outros testes de modo manual (`"modo manual sem preco informado..."`, `"modo manual: produto sem custo..."`, `"modo manual sem custo: cenarios persistidos..."`) não usam `evaluateMlPriceScenario`/`calculateMlPricingScenarioForReceivable` diretamente nas asserções, então devem continuar passando sem mudança — confirme.

- [ ] **Step 4: Implementar a troca no código-fonte**

Em `app/api/projects/[id]/generate-ml-prices/route.ts`, adicione o import (ao lado do import existente de `evaluateMlPricingMatrix`/`quoteMlPricingMatrix`/`toMlPricingScenarioPersistence`):

```ts
import {
  evaluateMlPricingMatrix,
  quoteMlPricingMatrix,
  toMlPricingScenarioPersistence
} from "@/lib/ml-pricing-result-matrix";
```

por:

```ts
import {
  quoteMlPricingMatrix,
  receivableMlPricingMatrix,
  toMlPricingScenarioPersistence
} from "@/lib/ml-pricing-result-matrix";
```

(`evaluateMlPricingMatrix` deixa de ser usado nesta rota — confirme com `grep -n evaluateMlPricingMatrix app/api/projects/\[id\]/generate-ml-prices/route.ts` que não sobra nenhuma outra referência antes de remover do import.)

Troque o bloco `const matrix = ...` inteiro:

```ts
          const matrix = mode === "manual"
            ? await evaluateMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                price: manualPrice!,
                cost: cost ?? 0,
                taxPercent,
                extraPercent,
                extraFixedFee,
                dimensions,
                sellerReputation,
                selectedListingTypeId,
                selectedBuyerFreeShipping,
                recentShippingQuotes
              })
            : await quoteMlPricingMatrix({
```

por:

```ts
          const matrix = mode === "manual"
            ? await receivableMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                // No modo manual, o valor digitado (manualPrice) agora
                // significa "quanto o vendedor quer receber liquido" - o
                // preco de venda e RESOLVIDO a partir dele, nao usado
                // diretamente. initialPrice e so o palpite inicial do loop
                // de convergencia (nao precisa ser exato).
                initialPrice: manualPrice!,
                desiredNetReceivable: manualPrice!,
                cost: cost ?? 0,
                taxPercent,
                extraPercent,
                extraFixedFee,
                dimensions,
                sellerReputation,
                selectedListingTypeId,
                selectedBuyerFreeShipping,
                recentShippingQuotes
              })
            : await quoteMlPricingMatrix({
```

Não mude mais nada nesse bloco (o branch `quoteMlPricingMatrix`, o cálculo de `persistedScenarios` com o `.map(...)` de nulificação de lucro, e tudo depois continuam exatamente como estão).

- [ ] **Step 5: Rodar e confirmar que os testes passam**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: todos passam.

- [ ] **Step 6: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 7: Rodar a suíte completa (regressão ampla)**

Run: `npx vitest run`
Expected: nenhum teste fora deste arquivo quebra (`evaluateMlPricingMatrix` pode ainda ser usado em `app/api/pricing/results/[id]/category/route.ts` — isso é esperado e tratado na Task 7, não mexa nele aqui).

- [ ] **Step 8: Commit**

```bash
git add app/api/projects/[id]/generate-ml-prices/route.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(pricing): rota ML modo manual resolve preco por valor liquido desejado"
```

---

### Task 6: `generate-tiktok-prices/route.ts` e `generate-shopee-prices/route.ts` — branch manual usa `findXxxPriceForReceivable`

**Files:**
- Modify: `app/api/projects/[id]/generate-tiktok-prices/route.ts`
- Modify: `app/api/projects/[id]/generate-shopee-prices/route.ts`
- Test: `tests/generate-tiktok-prices-route.test.ts` (já existe)
- Test: `tests/generate-shopee-prices-route.test.ts` (já existe)

**Interfaces:**
- Consumes: `findTikTokPriceForReceivable` (Task 3), `findShopeePriceForReceivable` (Task 4).
- Produces: nenhuma interface nova.

Estrutura idêntica nos dois arquivos (mesma correção, arquivos irmãos) — cobrindo os dois juntos como no plano anterior desta mesma sessão.

- [ ] **Step 1: TikTok — escrever o teste que falha**

Adicione ao final do describe em `tests/generate-tiktok-prices-route.test.ts` (reaproveitando `parent`/`withoutCost`/`request`/mocks já definidos no topo do arquivo):

```ts
  it("modo manual: valor digitado e tratado como recebivel desejado, preco resolvido cobre as taxas por cima", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent1: 44 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(response.status).toBe(200);
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent1",
          status: "ok"
        })
      })
    );
    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    // O preco resolvido cobre o valor desejado + taxas - tem que ser maior
    // que os 44 digitados (a comissao TikTok minima e 6%+R$6, entao mesmo
    // no melhor caso o preco fica bem acima do recebivel puro).
    expect(call[0].data.suggestedPrice).toBeGreaterThan(44);
  });
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts -t "recebivel desejado"`
Expected: FAIL (`suggestedPrice` ainda vem igual a 44, já que a rota hoje trata o valor digitado como preço final).

- [ ] **Step 3: TikTok — implementar a troca**

Em `app/api/projects/[id]/generate-tiktok-prices/route.ts`, troque o import:

```ts
import {
  evaluateTikTokPrice,
  findMinimumTikTokPrice,
  TIKTOK_POLICY_VERSION
} from "@/lib/tiktok-pricing";
```

por:

```ts
import {
  findMinimumTikTokPrice,
  findTikTokPriceForReceivable,
  TIKTOK_POLICY_VERSION
} from "@/lib/tiktok-pricing";
```

Na função `calculateProduct`, troque o bloco `const scenario = ...`:

```ts
  const scenario = body.mode === "manual"
    ? evaluateTikTokPrice({
        priceCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumTikTokPrice({
```

por:

```ts
  const scenario = body.mode === "manual"
    // manualPrice agora significa "valor liquido desejado" - resolve o
    // preco que atinge esse recebivel, nao usa o valor como preco final.
    ? findTikTokPriceForReceivable({
        desiredNetReceivableCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumTikTokPrice({
```

Não mude mais nada na função (o resto do `return { data: {...} }` continua igual — `suggestedPrice: centsToMoney(scenario.priceCents)` já reflete o preço RESOLVIDO automaticamente, sem precisar de nenhuma outra mudança).

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts`
Expected: todos passam.

- [ ] **Step 5: Shopee — mesma mudança**

`tests/generate-shopee-prices-route.test.ts` usa exatamente a mesma estrutura de fixtures do TikTok (`user`/`project`/`parent` com `id: "parent1"`/`request()`). Adicione ao final do describe:

```ts
  it("modo manual: valor digitado e tratado como recebivel desejado, preco resolvido cobre as taxas por cima", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent1: 44 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(response.status).toBe(200);
    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    expect(call[0].data.status).toBe("ok");
    expect(call[0].data.suggestedPrice).toBeGreaterThan(44);
  });
```

Em `app/api/projects/[id]/generate-shopee-prices/route.ts`, troque o import:

```ts
import {
  evaluateShopeePrice,
  findMinimumShopeePrice,
  SHOPEE_POLICY_VERSION,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
```

por:

```ts
import {
  findMinimumShopeePrice,
  findShopeePriceForReceivable,
  SHOPEE_POLICY_VERSION,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
```

E na função `calculateProduct`, troque:

```ts
  const scenario = body.mode === "manual"
    ? evaluateShopeePrice({
        priceCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        sellerType,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumShopeePrice({
```

por:

```ts
  const scenario = body.mode === "manual"
    // manualPrice agora significa "valor liquido desejado" - resolve o
    // preco que atinge esse recebivel, nao usa o valor como preco final.
    ? findShopeePriceForReceivable({
        desiredNetReceivableCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        sellerType,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumShopeePrice({
```

Não mude mais nada na função (`sellerType` continua no branch margem intocado; o resto do `return` continua igual).

- [ ] **Step 6: Rodar os testes do Shopee e confirmar que passam**

Run: `npx vitest run tests/generate-shopee-prices-route.test.ts`
Expected: todos passam.

- [ ] **Step 7: Checar tipos e rodar a suíte completa**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

Run: `npx vitest run`
Expected: nenhuma regressão em outros arquivos.

- [ ] **Step 8: Commit**

```bash
git add app/api/projects/[id]/generate-tiktok-prices/route.ts app/api/projects/[id]/generate-shopee-prices/route.ts tests/generate-tiktok-prices-route.test.ts tests/generate-shopee-prices-route.test.ts
git commit -m "feat(pricing): rotas TikTok e Shopee modo manual resolvem preco por valor liquido desejado"
```

---

### Task 7: `app/api/pricing/results/[id]/category/route.ts` — remove a exigência de custo

**Files:**
- Modify: `app/api/pricing/results/[id]/category/route.ts:101-106`
- Test: `tests/pricing-category-route.test.ts` (já existe — usa os fixtures `result`/`matrixInput`/`scenario()`/`request()`/`context` definidos no topo do arquivo, mocks de `@/lib/ml-pricing-scenarios` via `importActual` + `calculateMlPricingScenario`/`evaluateMlPriceScenario` sobrescritos; `quoteMlPricingMatrix`/`evaluateMlPricingMatrix` NÃO são mockados — rodam de verdade, chamando por baixo dos panos as funções mockadas de `ml-pricing-scenarios`)

**Interfaces:**
- Consumes: nada novo.
- Produces: nenhuma interface nova — só remove uma trava.

- [ ] **Step 1: Escrever o teste que falha**

Em `tests/pricing-category-route.test.ts`, existe um teste em ~linha 586, `"resultado de preço manual (desiredMarginPercent null): reconfirma categoria reavaliando o preço existente, sem convergir margem zero"`, que já cobre o caminho de modo manual (usando o fixture `result` base, que tem `cost: 50`). Adicione um teste irmão logo depois desse, cobrindo o mesmo caminho mas com `cost: null` — hoje ele bate no 422 antes até de chegar no `evaluateMlPriceScenario`:

```ts
  it("resultado de preco manual SEM custo: confirma categoria normalmente (nao trava mais em 'Resultado sem custo valido')", async () => {
    resultFindUnique.mockResolvedValue({
      ...result,
      cost: null,
      desiredMarginPercent: null,
      suggestedPrice: 120
    });
    evaluateMlPriceScenario.mockImplementation(async (input) =>
      scenario(input.listingTypeId, input.buyerFreeShipping, {
        suggestedPrice: input.price,
        netProfit: null,
        netMarginPercent: null
      }) as never
    );

    const response = await PUT(
      request("PUT", { categoryId: "MLB123" }),
      context
    );
    const body = await response.json();

    expect(response.status).not.toBe(422);
    expect(body.error).not.toBe("Resultado sem custo válido.");
    expect(response.status).toBe(200);
    expect(body.result.suggestedPrice).toBe(120);
  });
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/pricing-category-route.test.ts -t "SEM custo"`
Expected: FAIL — `response.status` é `422`, `body.error` é `"Resultado sem custo válido."`.

- [ ] **Step 3: Remover a exigência de custo**

Em `app/api/pricing/results/[id]/category/route.ts`, remova o bloco (linhas 101-106):

```ts
  if (result.cost == null || result.cost <= 0) {
    return NextResponse.json(
      { ok: false, error: "Resultado sem custo válido." },
      { status: 422 }
    );
  }

```

Essa remoção quebra a narrowing de tipo que o TypeScript fazia (`result.cost` deixa de ser inferido como `number` depois desse guard, volta a ser `number | null`) nos dois usos abaixo, que exigem `cost: number`. Troque:

```ts
  const matrix = isManualPriceResult
    ? await evaluateMlPricingMatrix({
        categoryId,
        price: result.suggestedPrice!,
        cost: result.cost,
        taxPercent: result.taxPercent ?? 0,
        extraPercent: result.extraPercent ?? 0,
        extraFixedFee: result.extraFixedFee ?? 0,
        dimensions: readMlPackageDimensions(raw),
        sellerReputation,
        selectedListingTypeId,
        selectedBuyerFreeShipping
      })
    : await quoteMlPricingMatrix({
        categoryId,
        initialPrice:
          result.currentPrice ??
          result.suggestedPrice ??
          Math.max(result.cost * 2, 10),
        cost: result.cost,
        desiredMarginPercent: result.desiredMarginPercent ?? 0,
```

por:

```ts
  const matrix = isManualPriceResult
    ? await evaluateMlPricingMatrix({
        categoryId,
        price: result.suggestedPrice!,
        // cost pode ser null aqui (resultado de modo valor desejado sem
        // custo cadastrado) - so entra pra calcular lucro/margem
        // informativos, nunca pro preco/categoria em si.
        cost: result.cost ?? 0,
        taxPercent: result.taxPercent ?? 0,
        extraPercent: result.extraPercent ?? 0,
        extraFixedFee: result.extraFixedFee ?? 0,
        dimensions: readMlPackageDimensions(raw),
        sellerReputation,
        selectedListingTypeId,
        selectedBuyerFreeShipping
      })
    : await quoteMlPricingMatrix({
        categoryId,
        initialPrice:
          result.currentPrice ??
          result.suggestedPrice ??
          Math.max((result.cost ?? 0) * 2, 10),
        cost: result.cost ?? 0,
        desiredMarginPercent: result.desiredMarginPercent ?? 0,
```

Não mude mais nada nesse bloco (o resto dos campos passados pras duas chamadas continua igual).

- [ ] **Step 4: Rodar e confirmar que o teste passa**

Run: `npx vitest run tests/pricing-category-route.test.ts`
Expected: todos passam, incluindo o novo (regressão nos demais).

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/pricing/results/[id]/category/route.ts tests/pricing-category-route.test.ts
git commit -m "fix(pricing): confirmacao de categoria ML nao exige mais custo"
```

---

### Task 8: UI — "Preço manual" vira "Valor desejado (líquido)"

**Files:**
- Modify: `components/ManualPriceGrid.tsx`
- Modify: `components/MlPricingPanel.tsx`
- Modify: `components/TikTokPricingPanel.tsx`
- Modify: `components/ShopeePricingPanel.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts` (asserta os textos antigos em várias linhas — precisa acompanhar a mudança)

**Interfaces:**
- Consumes: nada novo.
- Produces: nenhuma interface nova — só texto visível ao usuário. Nomes internos (`mode: "manual"`, `manualPrices`, `buildManualPricesPayload`, `setMode`) **não mudam**.

- [ ] **Step 1: `ManualPriceGrid.tsx`**

Troque (3 ocorrências, confirme cada uma com `grep -n "Preço manual" components/ManualPriceGrid.tsx` antes e depois):
- linha ~34-38 (comentário): `// Foca especificamente o input de "Preço manual" (nao o de "Custo", que` → `// Foca especificamente o input de "Valor desejado" (nao o de "Custo", que`
- linha ~38: `.querySelector<HTMLInputElement>('input[aria-label^="Preço manual de "]')` → `.querySelector<HTMLInputElement>('input[aria-label^="Valor desejado de "]')`
- linha ~81 (cabeçalho da coluna): `<th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Preço manual</th>` → `<th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Valor desejado (líquido)</th>`
- linha ~125 (aria-label): `aria-label={\`Preço manual de ${product.name}\`}` → `aria-label={\`Valor desejado de ${product.name}\`}`

- [ ] **Step 2: `MlPricingPanel.tsx`, `TikTokPricingPanel.tsx`, `ShopeePricingPanel.tsx`**

Nos 3 arquivos, texto **idêntico** nas 3 ocorrências:
- toggle: `Por preço manual` → `Por valor desejado`
- mensagem de validação por produto: `` `Preço manual inválido para "${product.name}".` `` → `` `Valor desejado inválido para "${product.name}".` ``
- mensagem de validação geral: `"Nenhum preço manual válido informado."` → `"Nenhum valor desejado válido informado."`

Confirme cada troca com `grep -n "Por preço manual\|Preço manual inválido\|Nenhum preço manual" components/MlPricingPanel.tsx components/TikTokPricingPanel.tsx components/ShopeePricingPanel.tsx` antes e depois — 3 ocorrências por arquivo, 9 no total.

- [ ] **Step 3: `tests/pricing-marketplace-ui.test.ts`**

Este arquivo asserta os textos antigos em múltiplos pontos (confirme com `grep -n "Preço manual\|Por preço manual" tests/pricing-marketplace-ui.test.ts` antes de editar — pelo menos estas ocorrências, já confirmadas nesta sessão: linhas 408, 436, 441, 480, 492, 519, 524, 563, 575, 998, 1003, 1043, 1053). Troque cada uma:
- `[aria-label="Preço manual de Finalista"]` → `[aria-label="Valor desejado de Finalista"]`
- `.includes("Por preço manual")` → `.includes("Por valor desejado")`
- `[aria-label="Preço manual de Produto 1"]` → `[aria-label="Valor desejado de Produto 1"]`
- `"Nenhum preço manual válido informado."` → `"Nenhum valor desejado válido informado."`

Faça a troca com um comando de substituição no arquivo inteiro em vez de editar linha por linha manualmente (todas as ocorrências seguem o mesmo texto exato):

```bash
sed -i '' \
  -e 's/Preço manual de/Valor desejado de/g' \
  -e 's/Por preço manual/Por valor desejado/g' \
  -e 's/Nenhum preço manual válido informado\./Nenhum valor desejado válido informado./g' \
  tests/pricing-marketplace-ui.test.ts
```

(`sed -i ''` é a sintaxe BSD/macOS usada neste projeto — confirme que está rodando em macOS, que é o ambiente desta sessão; em Linux seria `sed -i` sem o `''`.)

- [ ] **Step 4: Rodar a suíte completa e confirmar que nada quebrou**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts`
Expected: todos os testes passam com os textos novos.

Run: `npx vitest run`
Expected: nenhuma regressão em nenhum outro arquivo (grep geral por segurança: `grep -rln "Preço manual\|Por preço manual" --include="*.tsx" --include="*.ts" . | grep -v node_modules` não deve retornar nenhum arquivo de `components/`, `app/`, ou `tests/` além dos já tratados nesta task — se retornar algo, trate também antes de fechar esta task).

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add components/ManualPriceGrid.tsx components/MlPricingPanel.tsx components/TikTokPricingPanel.tsx components/ShopeePricingPanel.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): renomeia \"Preço manual\" para \"Valor desejado (líquido)\" na UI"
```

---

### Task 9: `lib/pricing-engine.ts` — planilha avulsa aceita "Valor Líquido Desejado"

**Files:**
- Modify: `lib/pricing-engine.ts`
- Test: `tests/pricing-engine-catalog-resolution.test.ts` (já existe, tem mocks de `calculateMlPricingScenario` — este task usa o mesmo padrão, mockando `calculateMlPricingScenarioForReceivable` também)

**Interfaces:**
- Consumes: `calculateMlPricingScenarioForReceivable` (Task 1, `@/lib/ml-pricing-scenarios`).
- Produces: nenhuma interface pública nova — `calculatePricingForRow` continua com a mesma assinatura; só passa a reconhecer uma nova coluna de linha (`"Valor Líquido Desejado"`) e ramificar internamente.

- [ ] **Step 1: Escrever o teste que falha**

Adicione ao final de `tests/pricing-engine-catalog-resolution.test.ts` (reaproveitando `mockPricingFeeLookup`, `officialScenario`, os mocks de `calculateMlPricingScenario` já hoisted no topo do arquivo — adicione `calculateMlPricingScenarioForReceivable` ao mesmo `vi.hoisted`/`vi.mock` de `@/lib/ml-pricing-scenarios` já existente):

Primeiro, localize o bloco existente (topo do arquivo):

```ts
const { calculateMlPricingScenario } = vi.hoisted(() => ({ calculateMlPricingScenario: vi.fn() }));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario }));
```

e troque por:

```ts
const { calculateMlPricingScenario, calculateMlPricingScenarioForReceivable } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  calculateMlPricingScenarioForReceivable: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable
}));
```

E no `beforeEach` já existente, adicione `calculateMlPricingScenarioForReceivable.mockReset();` ao lado do `calculateMlPricingScenario.mockReset();` já presente.

Depois, adicione ao final do arquivo:

```ts
describe("calculatePricingForRow com Valor Liquido Desejado (planilha avulsa)", () => {
  it("linha com Valor Liquido Desejado chama calculateMlPricingScenarioForReceivable, nao calculateMlPricingScenario, e nao exige custo", async () => {
    mockPricingFeeLookup();
    calculateMlPricingScenarioForReceivable.mockResolvedValue(
      officialScenario({ suggestedPrice: 120, netReceivable: 100 })
    );

    const result = await calculatePricingForRow({
      "Nome do Produto": "Produto valor desejado",
      Custo: "",
      "Preço Atual": 90,
      "Categoria ML": "MLB123",
      "Valor Liquido Desejado": "100,00"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenarioForReceivable).toHaveBeenCalledWith(
      expect.objectContaining({ desiredNetReceivable: 100 })
    );
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(result.status).not.toBe("error");
    expect(result.cost).toBeNull();
  });

  it("linha sem Valor Liquido Desejado continua no modo margem, exigindo custo (regressao)", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow({
      "Nome do Produto": "Produto sem valor desejado",
      Custo: "",
      "Preço Atual": 90,
      "Categoria ML": "MLB123"
    }, null, "pr1", { curatedCompetitors: [], suppressAutomaticCompetitors: true });

    expect(calculateMlPricingScenarioForReceivable).not.toHaveBeenCalled();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
    expect(result.status).toBe("error");
    expect(result.error).toContain("sem custo valido");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts -t "Valor Liquido Desejado"`
Expected: o primeiro teste FALHA (`normalizePricingRow` ainda não lê essa coluna, então cai no modo margem de qualquer forma e bate no gate de custo). O segundo já deve PASSAR (regressão, comportamento atual).

- [ ] **Step 3: Implementar em `lib/pricing-engine.ts`**

Adicione o import de `calculateMlPricingScenarioForReceivable` (ao lado do import já existente de `calculateMlPricingScenario`):

```ts
import {
  calculateMlPricingScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
```

por:

```ts
import {
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
```

Na função `normalizePricingRow`, adicione a leitura da nova coluna logo depois de `cost` (linha `cost: parseBrazilianNumber(row.Custo ?? row.custo ?? row["Custo do produto"] ?? row["Preço de Custo"]),`):

```ts
    cost: parseBrazilianNumber(row.Custo ?? row.custo ?? row["Custo do produto"] ?? row["Preço de Custo"]),
    desiredNetReceivable: parseBrazilianNumber(
      row["Valor Líquido Desejado"] ?? row["Valor liquido desejado"] ?? row["Valor Liquido Desejado"]
    ),
```

Em `calculatePricingForRow`, troque o guard de custo (linhas ~93-99):

```ts
  const normalized = normalizePricingRow(row);
  if (!normalized.productName) {
    return errorResult(row, "Produto sem nome.");
  }
  if (normalized.cost === null && !options?.allowMissingCost) {
    return errorResult(row, `Produto "${normalized.productName}" sem custo valido.`);
  }
```

por:

```ts
  const normalized = normalizePricingRow(row);
  if (!normalized.productName) {
    return errorResult(row, "Produto sem nome.");
  }
  // "Valor Liquido Desejado" e o novo modo de precificacao (planilha
  // avulsa) - o preco e RESOLVIDO a partir desse valor, custo nunca e
  // necessario pra isso. allowMissingCost continua servindo pro caso
  // separado da rota de projeto (generate-ml-prices), que passa a flag
  // explicitamente.
  const hasReceivableTarget = normalized.desiredNetReceivable !== null;
  if (normalized.cost === null && !hasReceivableTarget && !options?.allowMissingCost) {
    return errorResult(row, `Produto "${normalized.productName}" sem custo valido.`);
  }
```

Por fim, troque o bloco de cotação oficial (linhas ~191-200):

```ts
  let officialScenario = await calculateMlPricingScenario({
    ...scenarioInput,
    buyerFreeShipping: normalized.buyerFreeShipping
  });
  if (!normalized.buyerFreeShipping && officialScenario.mandatoryFreeShipping) {
    officialScenario = await calculateMlPricingScenario({
      ...scenarioInput,
      buyerFreeShipping: true
    });
  }
```

por:

```ts
  // Nao usa spread de scenarioInput pra calculateMlPricingScenarioForReceivable:
  // scenarioInput tem desiredMarginPercent (campo que MlReceivableTargetInput
  // nao declara) - o TypeScript rejeitaria como propriedade em excesso num
  // literal de objeto. Lista os campos explicitamente em vez disso.
  let officialScenario = hasReceivableTarget
    ? await calculateMlPricingScenarioForReceivable({
        categoryId: scenarioInput.categoryId,
        listingTypeId: scenarioInput.listingTypeId,
        initialPrice: scenarioInput.initialPrice,
        cost: scenarioInput.cost,
        taxPercent: scenarioInput.taxPercent,
        extraPercent: scenarioInput.extraPercent,
        extraFixedFee: scenarioInput.extraFixedFee,
        dimensions: scenarioInput.dimensions,
        sellerReputation: scenarioInput.sellerReputation,
        desiredNetReceivable: normalized.desiredNetReceivable!,
        buyerFreeShipping: normalized.buyerFreeShipping
      })
    : await calculateMlPricingScenario({
        ...scenarioInput,
        buyerFreeShipping: normalized.buyerFreeShipping
      });
  if (!normalized.buyerFreeShipping && officialScenario.mandatoryFreeShipping) {
    officialScenario = hasReceivableTarget
      ? await calculateMlPricingScenarioForReceivable({
          categoryId: scenarioInput.categoryId,
          listingTypeId: scenarioInput.listingTypeId,
          initialPrice: scenarioInput.initialPrice,
          cost: scenarioInput.cost,
          taxPercent: scenarioInput.taxPercent,
          extraPercent: scenarioInput.extraPercent,
          extraFixedFee: scenarioInput.extraFixedFee,
          dimensions: scenarioInput.dimensions,
          sellerReputation: scenarioInput.sellerReputation,
          desiredNetReceivable: normalized.desiredNetReceivable!,
          buyerFreeShipping: true
        })
      : await calculateMlPricingScenario({
          ...scenarioInput,
          buyerFreeShipping: true
        });
  }
```

`scenarioInput.cost` já é `normalized.cost ?? 0` (campo já existente de uma mudança de sessão anterior, confirme lendo `scenarioInput` logo acima deste bloco) — não precisa de nenhum `?? 0` adicional aqui, só reusar `scenarioInput.cost` como está.

- [ ] **Step 4: Rodar e confirmar que os testes passam**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts`
Expected: todos passam, incluindo os 2 novos.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npx vitest run`
Expected: nenhuma regressão.

- [ ] **Step 7: Commit**

```bash
git add lib/pricing-engine.ts tests/pricing-engine-catalog-resolution.test.ts
git commit -m "feat(pricing): planilha avulsa aceita Valor Liquido Desejado, resolve preco sem exigir custo"
```

---

### Task 10: `components/PricingImportForm.tsx` — toggle margem/valor-desejado

**Files:**
- Modify: `components/PricingImportForm.tsx`

**Interfaces:**
- Consumes: nada novo (a rota `app/api/pricing/process/route.ts` não muda — Task 9 já fez `calculatePricingForRow` reconhecer a coluna nova automaticamente).
- Produces: nenhuma interface nova.

Sem teste automatizado dedicado (mesma decisão já tomada nesta sessão pra componentes sem infraestrutura de teste `.tsx` — cobertura vem de `tsc --noEmit` e checagem manual).

- [ ] **Step 1: Adicionar o estado do modo**

Em `components/PricingImportForm.tsx`, no topo do componente, troque:

```ts
  const [pricingRules, setPricingRules] = useState({
    taxPercent: "0",
    extraFixedFee: "0",
    extraPercent: "0",
    desiredMarginPercent: "20",
    defaultHeightCm: "",
    defaultWidthCm: "",
    defaultLengthCm: "",
    defaultWeightG: "",
    sellerReputation: "Verde / Sem reputação",
    listingType: "Clássico"
  });
```

por:

```ts
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [pricingRules, setPricingRules] = useState({
    taxPercent: "0",
    extraFixedFee: "0",
    extraPercent: "0",
    desiredMarginPercent: "20",
    desiredNetReceivable: "",
    defaultHeightCm: "",
    defaultWidthCm: "",
    defaultLengthCm: "",
    defaultWeightG: "",
    sellerReputation: "Verde / Sem reputação",
    listingType: "Clássico"
  });
```

- [ ] **Step 2: Adicionar o toggle na UI, logo acima do grid de campos**

Troque:

```tsx
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <LabeledInput
            label="Imposto %"
            value={pricingRules.taxPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, taxPercent: value }))}
          />
          <LabeledInput
            label="Taxa extra fixa"
            value={pricingRules.extraFixedFee}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraFixedFee: value }))}
          />
          <LabeledInput
            label="Taxa extra %"
            value={pricingRules.extraPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraPercent: value }))}
          />
          <LabeledInput
            label="Margem desejada %"
            value={pricingRules.desiredMarginPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredMarginPercent: value }))}
          />
```

por:

```tsx
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setMode("margin")}
            className="h-9 rounded-full px-4 text-sm font-medium transition-colors"
            style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)", border: "1px solid var(--line)" }}
          >
            Por margem
          </button>
          <button
            type="button"
            onClick={() => setMode("manual")}
            className="h-9 rounded-full px-4 text-sm font-medium transition-colors"
            style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)", border: "1px solid var(--line)" }}
          >
            Por valor desejado
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <LabeledInput
            label="Imposto %"
            value={pricingRules.taxPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, taxPercent: value }))}
          />
          <LabeledInput
            label="Taxa extra fixa"
            value={pricingRules.extraFixedFee}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraFixedFee: value }))}
          />
          <LabeledInput
            label="Taxa extra %"
            value={pricingRules.extraPercent}
            onChange={(value) => setPricingRules((prev) => ({ ...prev, extraPercent: value }))}
          />
          {mode === "margin" ? (
            <LabeledInput
              label="Margem desejada %"
              value={pricingRules.desiredMarginPercent}
              onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredMarginPercent: value }))}
            />
          ) : (
            <LabeledInput
              label="Valor desejado (líquido)"
              value={pricingRules.desiredNetReceivable}
              onChange={(value) => setPricingRules((prev) => ({ ...prev, desiredNetReceivable: value }))}
            />
          )}
```

- [ ] **Step 3: Enviar o campo certo no payload da linha**

Troque, dentro de `submit()`:

```ts
            row: {
              ...parsed.rows[index],
              "Imposto %": pricingRules.taxPercent,
              "Taxa extra fixa": pricingRules.extraFixedFee,
              "Taxa extra %": pricingRules.extraPercent,
              "Margem desejada %": pricingRules.desiredMarginPercent,
              "Reputacao vendedor": pricingRules.sellerReputation,
              "Tipo de Anúncio": pricingRules.listingType,
              LinhaPlanilha: index + 2
            }
```

por:

```ts
            row: {
              ...parsed.rows[index],
              "Imposto %": pricingRules.taxPercent,
              "Taxa extra fixa": pricingRules.extraFixedFee,
              "Taxa extra %": pricingRules.extraPercent,
              ...(mode === "margin"
                ? { "Margem desejada %": pricingRules.desiredMarginPercent }
                : { "Valor Líquido Desejado": pricingRules.desiredNetReceivable }),
              "Reputacao vendedor": pricingRules.sellerReputation,
              "Tipo de Anúncio": pricingRules.listingType,
              LinhaPlanilha: index + 2
            }
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Checagem manual**

Releia o componente e confirme: o toggle troca `mode`; quando `mode === "manual"`, o campo "Margem desejada %" desaparece e "Valor desejado (líquido)" aparece no lugar; o botão de submeter continua funcionando independente do modo (não depende de `mode` pra habilitar/desabilitar, só de `parsed.rows.length`/`missingColumns`). Se `npm run dev` estiver disponível nesta sessão, abra `/precificacao`, cole uma planilha de teste (com "Nome do Produto" e "Custo", mesmo que "Custo" fique vazio já que o modo valor-desejado não exige) e confirme visualmente que o toggle funciona e que o campo certo aparece; se não for possível testar ao vivo, deixe essa checagem anotada pro usuário confirmar depois do deploy.

- [ ] **Step 6: Commit**

```bash
git add components/PricingImportForm.tsx
git commit -m "feat(pricing): toggle margem/valor-desejado na planilha avulsa"
```

---

### Task 11: Verificação final

**Files:** nenhum arquivo novo — task de verificação.

- [ ] **Step 1: Rodar a suíte de testes completa**

Run: `npx vitest run`
Expected: todos os testes passam — nenhuma regressão em nenhum dos arquivos tocados por este plano nem em nenhum outro.

- [ ] **Step 2: Checar tipos do projeto inteiro**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Revisão manual rápida — checklist do spec**

Confirme lendo o diff acumulado que:
- Não sobra nenhum caminho de código que trate o valor digitado em modo manual como preço final (ML, TikTok, Shopee, planilha avulsa) — sempre resolve o preço a partir do valor desejado.
- Custo continua totalmente opcional nesse modo, em todos os 4 lugares.
- Confirmação de categoria ML funciona sem custo.
- A tabela de resultado pós-geração (TikTok/Shopee/ML) não foi tocada — continua editando preço de venda ao vivo.
- Nenhum texto de UI residual ainda diz "Preço manual"/"Por preço manual" (`grep -rn "Preço manual\|Por preço manual" components/ app/ tests/` deve voltar vazio).

Nenhum commit adicional necessário — é a checagem final antes do merge (a cargo de `finishing-a-development-branch`).
