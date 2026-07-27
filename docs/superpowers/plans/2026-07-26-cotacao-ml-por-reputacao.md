# Cotacao ML por Reputacao Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer toda precificacao do Automatruth usar comissao e custo de envio cotados pela API oficial do Mercado Livre com a reputacao escolhida por projeto, sem usar o perfil comercial da conta central.

**Architecture:** Um modulo puro centraliza reputacao, embalagem e a logistica interna fixa `me2/drop_off`. Um cliente de cotacao chama `listing_prices` e `shipping_options/free`, aplica cache curto auditavel e devolve um contrato unico ao motor iterativo. Geracao em lote, simulacao interativa, planilha avulsa e inteligencia de mercado consomem esse mesmo contrato; a persistencia guarda os quatro cenarios possiveis (Classico/Premium x frete pago/gratis).

**Tech Stack:** Next.js 15, TypeScript, Prisma/PostgreSQL, Vitest, Mercado Livre REST API, Playwright headed, EasyPanel.

## Global Constraints

- A conta Mercado Livre central serve somente para autenticar chamadas da API.
- Nenhuma conta Mercado Livre dos projetos sera conectada ao Automatruth.
- A reputacao e escolhida na geracao: `verde`, `amarelo` ou `laranja_vermelho`.
- O contexto enviado deve fixar `seller_status=normal` e `seller_type=normal`.
- Nao existe seletor de modalidade logistica.
- A logistica interna e sempre `mode=me2` e `logistic_type=drop_off`.
- Consultar separadamente `free_shipping=false` e `free_shipping=true`.
- Nunca forcar diferenca entre os dois fretes quando a API devolver valores iguais.
- Nunca usar a tabela fixa como fallback silencioso.
- Sem categoria ou dimensoes completas, a cotacao fica indisponivel e nao produz margem exata.
- O navegador de validacao deve ser visivel e permanecer aberto ate o termino.

---

## File Structure

### Novos arquivos

- `lib/ml-pricing-context.ts`: tipos, mapeamento de reputacao e constantes de logistica/vendedor neutro.
- `lib/ml-package-dimensions.ts`: normalizacao unica de peso e dimensoes de embalagem.
- `lib/ml-official-pricing-quote.ts`: chamadas oficiais, cache curto e contrato auditavel de comissao + envio.
- `tests/ml-pricing-context.test.ts`: mapeamento de reputacao e constantes.
- `tests/ml-package-dimensions.test.ts`: leitura e validacao de embalagem.
- `tests/ml-official-pricing-quote.test.ts`: contrato das chamadas, cache, falhas e campos financeiros.
- `tests/pricing-simulate-route.test.ts`: autorizacao e recotacao interativa.
- `tests/pricing-scenario-schema.test.ts`: contrato do schema e da migration.
- `tests/no-legacy-shipping-table.test.ts`: impede regressao para a matriz local.
- `prisma/migrations/20260726140000_official_ml_quotes/migration.sql`: snapshot auditavel e quatro cenarios.

### Arquivos modificados

- `.env.example`: `ML_QUOTE_USER_ID` e `ML_PRICING_QUOTE_TTL_MS`.
- `lib/ml-pricing-scenarios.ts`: motor iterativo baseado exclusivamente no cliente oficial.
- `lib/pricing-engine.ts`: planilha avulsa deixa de consultar a tabela local.
- `prisma/schema.prisma`: reputacao da rodada e metadados da cotacao.
- `app/api/projects/[id]/generate-ml-prices/route.ts`: matriz de quatro cenarios e reputacao explicita.
- `app/api/pricing/results/[id]/simulate/route.ts`: recotacao por preco/frete sem limite local.
- `app/api/pricing/process/route.ts`: persistencia oficial para planilha avulsa.
- `app/api/products/[id]/market/route.ts`: leitura de cotacao oficial, sem tabela verde implicita.
- `components/MlPricingPanel.tsx`: texto de origem oficial e reputacao.
- `components/PricingDecisionTable.tsx`: obrigatoriedade e custos vindos da API.
- `components/PricingImportForm.tsx`: dimensoes padrao de embalagem para planilha avulsa.
- `components/MarketIntelPanel.tsx`: remove edicao baseada em tabela e mostra estado oficial.
- `tests/ml-pricing-scenarios.test.ts`
- `tests/generate-ml-prices-route.test.ts`
- `tests/generate-ml-prices-route-engine-integration.test.ts`
- `tests/pricing-decision-table.test.ts`
- `tests/pricing-engine-catalog-resolution.test.ts`
- `README.md`

### Arquivos removidos ao final

- `lib/shipping-tables.ts`
- `tests/shipping-tables.test.ts`
- `lib/pricing-shipping-policy.ts`, se `rg` confirmar zero consumidores.

---

### Task 1: Contexto neutro e embalagem

**Files:**
- Create: `lib/ml-pricing-context.ts`
- Create: `lib/ml-package-dimensions.ts`
- Create: `tests/ml-pricing-context.test.ts`
- Create: `tests/ml-package-dimensions.test.ts`
- Modify: `.env.example`

**Interfaces:**
- Produces: `UiSellerReputation`, `MlApiReputation`, `ML_STANDARD_LOGISTICS`, `ML_NEUTRAL_SELLER_CONTEXT`, `parseUiSellerReputation()`, `toMlApiReputation()`.
- Produces: `MlPackageDimensions`, `readMlPackageDimensions(raw, defaults?)`.
- Consumes: `parseBrazilianNumber()` de `lib/utils.ts`.

- [ ] **Step 1: Escrever os testes falhando para reputacao**

```ts
import { describe, expect, it } from "vitest";
import {
  ML_NEUTRAL_SELLER_CONTEXT,
  ML_STANDARD_LOGISTICS,
  parseUiSellerReputation,
  toMlApiReputation
} from "@/lib/ml-pricing-context";

describe("contexto de cotacao ML", () => {
  it.each([
    ["Verde / sem reputação", "verde", "green"],
    ["Amarela", "amarelo", "yellow"],
    ["Laranja / Vermelha", "laranja_vermelho", "orange"]
  ])("normaliza %s", (raw, ui, api) => {
    const parsed = parseUiSellerReputation(raw);
    expect(parsed).toBe(ui);
    expect(toMlApiReputation(parsed)).toBe(api);
  });

  it("fixa contexto neutro e logistica sem opcao de UI", () => {
    expect(ML_STANDARD_LOGISTICS).toEqual({ mode: "me2", logisticType: "drop_off" });
    expect(ML_NEUTRAL_SELLER_CONTEXT).toEqual({ sellerStatus: "normal", sellerType: "normal" });
  });
});
```

- [ ] **Step 2: Escrever os testes falhando para embalagem**

```ts
import { describe, expect, it } from "vitest";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";

describe("readMlPackageDimensions", () => {
  it("normaliza embalagem em centimetros e gramas inteiros", () => {
    expect(readMlPackageDimensions({
      "Altura do Produto Embalado(cm)": "10,5",
      "Largura do Produto Embalado(cm)": "20",
      "Profundidade do produto Embalado(cm)": "30",
      PesoBruto: "0,761"
    })).toEqual({ heightCm: 10.5, widthCm: 20, lengthCm: 30, weightG: 761 });
  });

  it("nao cota com dimensoes incompletas", () => {
    expect(readMlPackageDimensions({ Altura: 10, Largura: 20, PesoBruto: 1 })).toBeNull();
  });
});
```

- [ ] **Step 3: Rodar os testes e confirmar a falha**

Run: `npx vitest run tests/ml-pricing-context.test.ts tests/ml-package-dimensions.test.ts`

Expected: FAIL porque os dois modulos ainda nao existem.

- [ ] **Step 4: Implementar os contratos minimos**

```ts
// lib/ml-pricing-context.ts
export type UiSellerReputation = "verde" | "amarelo" | "laranja_vermelho";
export type MlApiReputation = "green" | "yellow" | "orange";

export const ML_STANDARD_LOGISTICS = { mode: "me2", logisticType: "drop_off" } as const;
export const ML_NEUTRAL_SELLER_CONTEXT = { sellerStatus: "normal", sellerType: "normal" } as const;

export function parseUiSellerReputation(value: unknown): UiSellerReputation {
  const text = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (text.includes("amarel")) return "amarelo";
  if (text.includes("laranja") || text.includes("vermelh")) return "laranja_vermelho";
  return "verde";
}

export function toMlApiReputation(value: UiSellerReputation): MlApiReputation {
  return value === "amarelo" ? "yellow" : value === "laranja_vermelho" ? "orange" : "green";
}
```

```ts
import { parseBrazilianNumber } from "@/lib/utils";

export type MlPackageDimensions = {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightG: number;
};

export function readMlPackageDimensions(
  raw: Record<string, unknown>,
  defaults: Partial<MlPackageDimensions> = {}
): MlPackageDimensions | null {
  const read = (keys: string[]) => {
    for (const key of keys) {
      const value = parseBrazilianNumber(raw[key] as never);
      if (value !== null && value > 0) return value;
    }
    return null;
  };
  const heightCm = read(["Altura do Produto Embalado(cm)", "Altura (cm)", "Altura"]) ?? defaults.heightCm ?? null;
  const widthCm = read(["Largura do Produto Embalado(cm)", "Largura (cm)", "Largura"]) ?? defaults.widthCm ?? null;
  const lengthCm = read(["Profundidade do produto Embalado(cm)", "Comprimento (cm)", "Profundidade (cm)", "Comprimento", "Profundidade"]) ?? defaults.lengthCm ?? null;
  const explicitWeightG = read(["Peso (g)", "Peso g", "Peso padrao g", "Peso padrão (g)"]);
  const weightKg = read(["PesoBruto", "PesoLiquido", "Peso", "Peso bruto (Kg)"]);
  const weightG = explicitWeightG ?? (weightKg ? Math.round(weightKg * 1000) : defaults.weightG ?? null);
  return heightCm && widthCm && lengthCm && weightG
    ? { heightCm, widthCm, lengthCm, weightG: Math.round(weightG) }
    : null;
}
```

- [ ] **Step 5: Documentar as variaveis**

Adicionar a `.env.example`:

```dotenv
# Usuario tecnico ME2 usado apenas como caminho da API de cotacao.
# Reputacao/status/tipo do projeto sao enviados explicitamente na query.
ML_QUOTE_USER_ID=23825292
ML_PRICING_QUOTE_TTL_MS=300000
```

- [ ] **Step 6: Rodar os testes**

Run: `npx vitest run tests/ml-pricing-context.test.ts tests/ml-package-dimensions.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add .env.example lib/ml-pricing-context.ts lib/ml-package-dimensions.ts tests/ml-pricing-context.test.ts tests/ml-package-dimensions.test.ts
git commit -m "feat(pricing): definir contexto neutro de cotacao ML"
```

---

### Task 2: Cliente oficial de comissao e envio

**Files:**
- Create: `lib/ml-official-pricing-quote.ts`
- Create: `tests/ml-official-pricing-quote.test.ts`

**Interfaces:**
- Consumes: `meliFetch()`, `MlPackageDimensions`, `UiSellerReputation`, constantes do Task 1.
- Produces: `quoteOfficialMlScenario(input): Promise<OfficialMlScenarioQuote>`.
- Produces: `clearOfficialMlQuoteCache()` apenas para testes.

- [ ] **Step 1: Escrever o teste de contrato da API**

```ts
it("envia reputacao e contexto neutro sem ler o perfil da credencial", async () => {
  meliFetch
    .mockResolvedValueOnce({ ok: true, status: 200, body: {
      coverage: { all_country: {
        list_cost: 7.6,
        billable_weight: 500,
        currency_id: "BRL",
        discount: { rate: 0.2, type: "none", promoted_amount: 9.5 }
      }}
    }})
    .mockResolvedValueOnce({ ok: true, status: 200, body: [{
      listing_type_id: "gold_special",
      sale_fee_amount: 4.31,
      sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
    }] });

  const result = await quoteOfficialMlScenario({
    categoryId: "MLB58500",
    price: 35.9,
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    dimensions: { heightCm: 10, widthCm: 10, lengthCm: 10, weightG: 500 },
    sellerReputation: "amarelo"
  });

  expect(meliFetch).toHaveBeenNthCalledWith(1, "/users/23825292/shipping_options/free", {
    query: expect.objectContaining({
      dimensions: "10x10x10,500",
      item_price: 35.9,
      category_id: "MLB58500",
      listing_type_id: "gold_special",
      mode: "me2",
      logistic_type: "drop_off",
      free_shipping: false,
      reputation: "yellow",
      seller_status: "normal",
      seller_type: "normal"
    })
  });
  expect(meliFetch).toHaveBeenNthCalledWith(2, "/sites/MLB/listing_prices", {
    query: expect.objectContaining({
      category_id: "MLB58500",
      price: 35.9,
      listing_type_id: "gold_special",
      billable_weight: 500,
      logistic_type: "drop_off",
      shipping_mode: "me2"
    })
  });
  expect(result).toMatchObject({
    saleFeeAmount: 4.31,
    shippingCostAmount: 7.6,
    billableWeightG: 500,
    quoteSource: "official_api"
  });
});
```

- [ ] **Step 2: Adicionar testes para frete, obrigatoriedade, cache e falha**

Cobrir com respostas concretas:

```ts
expect(freeQuote.shippingCostAmount).toBe(15.9);
expect(paidQuote.shippingCostAmount).toBe(7.6);
expect(mandatoryQuote.mandatoryFreeShipping).toBe(true);
expect(secondEqualRequest.quoteSource).toBe("official_api_cache");
expect(unavailable.missingContext).toContain("shipping_options/free");
```

Considerar obrigatorio quando `discount.type === "mandatory"` ou quando a resposta trouxer `mandatory_free_shipping`.

- [ ] **Step 3: Rodar o teste e confirmar a falha**

Run: `npx vitest run tests/ml-official-pricing-quote.test.ts`

Expected: FAIL porque o cliente ainda nao existe.

- [ ] **Step 4: Implementar o tipo de retorno**

```ts
export type OfficialMlScenarioQuote = {
  listingTypeId: "gold_special" | "gold_pro";
  buyerFreeShipping: boolean;
  mandatoryFreeShipping: boolean;
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  quoteSource: "official_api" | "official_api_cache";
  quotedAt: string;
  missingContext: string | null;
  quoteMetadata: string;
};
```

O `quoteMetadata` deve conter somente parametros e campos financeiros seguros; nunca token, client secret ou cabecalho Authorization. Consultar envio antes da comissao para repassar o `billable_weight` oficial a `listing_prices`.

- [ ] **Step 5: Implementar chamadas e cache**

Usar `meliFetch`, dois `Map` internos e TTL:

```ts
type CacheEntry<T> = { expiresAt: number; value: T };
type FeeQuote = {
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
};
type ShippingQuote = {
  shippingCostAmount: number | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
  mandatoryFreeShipping: boolean;
};

const feeCache = new Map<string, CacheEntry<FeeQuote>>();
const shippingCache = new Map<string, CacheEntry<ShippingQuote>>();
const ttlMs = () => Number(process.env.ML_PRICING_QUOTE_TTL_MS || 300000);

function technicalUserId() {
  const value = process.env.ML_QUOTE_USER_ID?.trim();
  if (!value) throw new Error("ML_QUOTE_USER_ID nao configurado.");
  return value;
}
```

A chave de envio deve serializar reputacao, categoria, preco, tipo de anuncio, frete, dimensoes, condicao e constantes de contexto. A chave de comissao deve serializar categoria, preco, tipo, peso e logistica.

- [ ] **Step 6: Rodar o teste**

Run: `npx vitest run tests/ml-official-pricing-quote.test.ts`

Expected: PASS e nenhuma chamada a `getMlConnectionStatus()` ou `/users/me`.

- [ ] **Step 7: Commit**

```bash
git add lib/ml-official-pricing-quote.ts tests/ml-official-pricing-quote.test.ts
git commit -m "feat(pricing): cotar comissao e envio pela API oficial"
```

---

### Task 3: Motor financeiro iterativo sem tabela

**Files:**
- Modify: `lib/ml-pricing-scenarios.ts`
- Modify: `tests/ml-pricing-scenarios.test.ts`

**Interfaces:**
- Consumes: `quoteOfficialMlScenario()` do Task 2.
- Produces: `calculateMlPricingScenario()` para um tipo/frete.
- Produces: `evaluateMlPriceScenarios()` para os dois tipos no preco digitado.

- [ ] **Step 1: Trocar mocks da tabela pelo cliente oficial**

```ts
const { quoteOfficialMlScenario } = vi.hoisted(() => ({
  quoteOfficialMlScenario: vi.fn()
}));
vi.mock("@/lib/ml-official-pricing-quote", () => ({ quoteOfficialMlScenario }));
```

- [ ] **Step 2: Escrever testes falhando para os comportamentos financeiros**

```ts
it("mudar frete altera recebivel lucro e margem quando a API altera o custo", async () => {
  const quote = (overrides: Record<string, unknown> = {}) => ({
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 20,
    percentageFee: 10,
    fixedFeeAmount: 0,
    shippingCostAmount: 0,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: 0,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: "{}",
    ...overrides
  });
  const base = (overrides: Record<string, unknown> = {}) => ({
    categoryId: "MLB123",
    listingTypeId: "gold_special",
    price: 200,
    cost: 100,
    taxPercent: 6,
    extraPercent: 2,
    extraFixedFee: 3,
    buyerFreeShipping: false,
    dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 500 },
    sellerReputation: "verde",
    ...overrides
  });
  quoteOfficialMlScenario
    .mockResolvedValueOnce(quote({ shippingCostAmount: 6.65, buyerFreeShipping: false }))
    .mockResolvedValueOnce(quote({ shippingCostAmount: 13.25, buyerFreeShipping: true }));

  const paid = await evaluateMlPriceScenario(base({ buyerFreeShipping: false }) as never);
  const free = await evaluateMlPriceScenario(base({ buyerFreeShipping: true }) as never);

  expect(paid.netReceivable! - free.netReceivable!).toBeCloseTo(6.6, 2);
  expect(paid.netProfit).toBeGreaterThan(free.netProfit!);
  expect(paid.netMarginPercent).toBeGreaterThan(free.netMarginPercent!);
});

it("preserva valores iguais quando a API devolve o mesmo custo", async () => {
  quoteOfficialMlScenario.mockResolvedValue(quote({ shippingCostAmount: 11.95 }));
  const paid = await evaluateMlPriceScenario(base({ buyerFreeShipping: false }));
  const free = await evaluateMlPriceScenario(base({ buyerFreeShipping: true }));
  expect(paid.shippingCostAmount).toBe(free.shippingCostAmount);
});
```

Adicionar casos para:

- reputacao repassada em toda iteracao;
- Classico/Premium com taxas diferentes;
- preco alterado gerando nova cotacao;
- imposto e extras somente no lucro;
- `sale_fee_amount` sem dupla soma da taxa fixa;
- gratuidade obrigatoria;
- dimensoes ausentes;
- convergencia abaixo de R$ 0,01;
- limite de 10 iteracoes sem margem falsa.

- [ ] **Step 3: Rodar e confirmar falha**

Run: `npx vitest run tests/ml-pricing-scenarios.test.ts`

Expected: FAIL porque o motor ainda importa `shipping-tables`.

- [ ] **Step 4: Alterar as assinaturas**

```ts
export type MlPriceEvaluationInput = {
  categoryId: string;
  listingTypeId: "gold_special" | "gold_pro";
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
};

export type MlSuggestedPriceInput = Omit<MlPriceEvaluationInput, "price"> & {
  initialPrice: number;
  desiredMarginPercent: number;
};

export type CalculatedMlPricingScenario = OfficialMlScenarioQuote & {
  suggestedPrice: number | null;
  quoteConfidence: "official" | "unavailable";
  taxAmount: number | null;
  extraFeeAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
};

export function evaluateMlPriceScenario(
  input: MlPriceEvaluationInput
): Promise<CalculatedMlPricingScenario>;

export function evaluateMlPriceScenarios(
  input: Omit<MlPriceEvaluationInput, "listingTypeId">
): Promise<CalculatedMlPricingScenario[]>;

export function calculateMlPricingScenario(
  input: MlSuggestedPriceInput
): Promise<CalculatedMlPricingScenario>;
```

Remover `MlScenarioLogistics`, `FREE_SHIPPING_THRESHOLD` e `lookupShippingCost` do arquivo.

- [ ] **Step 5: Implementar formula e convergencia**

```ts
const netReceivable = roundMoney(price - quote.saleFeeAmount - quote.shippingCostAmount);
const taxAmount = roundMoney(price * taxPercent / 100);
const extraFeeAmount = roundMoney(price * extraPercent / 100 + extraFixedFee);
const netProfit = roundMoney(netReceivable - cost - taxAmount - extraFeeAmount);
const netMarginPercent = roundPercent(netProfit / price * 100);
```

Cada iteracao chama `quoteOfficialMlScenario()` com o preco candidato. Se a resposta tornar o frete obrigatorio, o cenario pago deve retornar `mandatoryFreeShipping=true` e ser marcado como impossivel para persistencia/UI, sem inventar outro custo.

- [ ] **Step 6: Rodar testes**

Run: `npx vitest run tests/ml-pricing-scenarios.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/ml-pricing-scenarios.ts tests/ml-pricing-scenarios.test.ts
git commit -m "refactor(pricing): usar cotacao oficial no motor de margem"
```

---

### Task 4: Persistencia auditavel de quatro cenarios

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260726140000_official_ml_quotes/migration.sql`
- Create: `tests/pricing-scenario-schema.test.ts`

**Interfaces:**
- Consumes: metadados de `OfficialMlScenarioQuote`.
- Produces: `PricingRun.sellerReputation`.
- Produces: chave unica `(pricingProductResultId, listingTypeId, buyerShippingStatus)`.

- [ ] **Step 1: Escrever teste estrutural falhando**

```ts
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("permite Classico/Premium para frete pago e gratis", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  expect(schema).toContain("sellerReputation       String");
  expect(schema).toContain("@@unique([pricingProductResultId, listingTypeId, buyerShippingStatus])");
  expect(schema).toContain("quoteSource");
  expect(schema).toContain("billableWeightG");
  expect(schema).toContain("quoteMetadata");
});
```

- [ ] **Step 2: Rodar e confirmar falha**

Run: `npx vitest run tests/pricing-scenario-schema.test.ts`

Expected: FAIL com os campos ausentes.

- [ ] **Step 3: Alterar o schema**

Adicionar:

```prisma
model PricingRun {
  // campos existentes
  sellerReputation String?
}

model PricingListingScenario {
  // campos existentes
  sellerReputation       String?
  mandatoryFreeShipping  Boolean  @default(false)
  quoteSource            String?
  quotedAt               DateTime?
  billableWeightG        Float?
  shippingDiscountRate   Float?
  shippingDiscountType   String?
  shippingPromotedAmount Float?
  quoteMetadata          String?

  @@unique([pricingProductResultId, listingTypeId, buyerShippingStatus])
}
```

- [ ] **Step 4: Criar migration explicita**

O SQL deve adicionar as colunas, remover
`PricingListingScenario_pricingProductResultId_listingTypeId_key` e criar:

```sql
CREATE UNIQUE INDEX "PricingListingScenario_result_listing_shipping_key"
ON "PricingListingScenario"(
  "pricingProductResultId",
  "listingTypeId",
  "buyerShippingStatus"
);
```

Antes do novo indice, atualizar nulos legados:

```sql
UPDATE "PricingListingScenario"
SET "buyerShippingStatus" = 'unknown'
WHERE "buyerShippingStatus" IS NULL;
```

- [ ] **Step 5: Gerar cliente e validar**

Run: `npx prisma generate`

Expected: Prisma Client gerado sem erro.

Run: `npx vitest run tests/pricing-scenario-schema.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260726140000_official_ml_quotes/migration.sql tests/pricing-scenario-schema.test.ts
git commit -m "feat(pricing): persistir cotacoes oficiais por frete"
```

---

### Task 5: Geracao por projeto com matriz oficial

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Modify: `tests/generate-ml-prices-route.test.ts`
- Modify: `tests/generate-ml-prices-route-engine-integration.test.ts`
- Modify: `components/MlPricingPanel.tsx`

**Interfaces:**
- Consumes: `parseUiSellerReputation()`, `readMlPackageDimensions()`, `calculateMlPricingScenario()`.
- Produces: quatro snapshots quando ambos os fretes sao permitidos; dois quando o pago se torna obrigatoriamente gratis.

- [ ] **Step 1: Escrever teste falhando para reputacao e ausencia de logistica configuravel**

```ts
await POST(req({
  reputation: "amarelo",
  logisticType: "fulfillment"
}), { params: Promise.resolve({ id: "proj1" }) });

expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({
  sellerReputation: "amarelo"
}));
expect(calculateMlPricingScenario).not.toHaveBeenCalledWith(expect.objectContaining({
  logistics: expect.anything()
}));
expect(pricingRunCreate).toHaveBeenCalledWith(expect.objectContaining({
  data: expect.objectContaining({ sellerReputation: "amarelo" })
}));
```

- [ ] **Step 2: Escrever teste falhando para a matriz**

```ts
const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
expect(scenarios.map((item: any) => [item.listingTypeId, item.buyerShippingStatus])).toEqual([
  ["gold_special", "paid_by_buyer"],
  ["gold_special", "free"],
  ["gold_pro", "paid_by_buyer"],
  ["gold_pro", "free"]
]);
expect(scenarios.every((item: any) => item.quoteSource === "official_api")).toBe(true);
```

- [ ] **Step 3: Rodar e confirmar falha**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts`

Expected: FAIL porque a rota cria apenas dois cenarios e aceita `logisticType`.

- [ ] **Step 4: Implementar a matriz**

```ts
const combinations = (["gold_special", "gold_pro"] as const).flatMap((listingTypeId) =>
  ([false, true] as const).map((buyerFreeShipping) => ({ listingTypeId, buyerFreeShipping }))
);

const scenarioInputs = await Promise.all(combinations.map((combination) =>
  calculateMlPricingScenario({
    ...financialInput,
    ...combination,
    sellerReputation,
    dimensions
  })
));
```

Remover leitura de `config.logisticType`. Filtrar somente o cenario
`paid_by_buyer` que retornar `mandatoryFreeShipping=true`; manter o cenario
gratis correspondente.

- [ ] **Step 5: Persistir todos os campos de auditoria**

Mapear `sellerReputation`, `mandatoryFreeShipping`, `quoteSource`, `quotedAt`,
`billableWeightG`, desconto e `quoteMetadata`. O cenario escolhido para os
campos legados e:

1. Classico + pago pelo comprador, se permitido;
2. Classico + gratis, se o pago for obrigatorio;
3. nunca Premium por default, salvo escolha anterior explicitamente persistida.

- [ ] **Step 6: Atualizar texto da geracao**

Em `MlPricingPanel`, manter somente margem, imposto e reputacao. Usar:

```tsx
setMessage("Gerando preços com comissão e custo de envio cotados na API oficial do Mercado Livre...");
```

- [ ] **Step 7: Rodar testes**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add 'app/api/projects/[id]/generate-ml-prices/route.ts' components/MlPricingPanel.tsx tests/generate-ml-prices-route.test.ts tests/generate-ml-prices-route-engine-integration.test.ts
git commit -m "feat(pricing): gerar matriz oficial por reputacao"
```

---

### Task 6: Simulador interativo dirigido pela resposta oficial

**Files:**
- Modify: `app/api/pricing/results/[id]/simulate/route.ts`
- Modify: `components/PricingDecisionTable.tsx`
- Create: `tests/pricing-simulate-route.test.ts`
- Modify: `tests/pricing-decision-table.test.ts`

**Interfaces:**
- Consumes: reputacao persistida em `PricingRun`.
- Produces: dois tipos de anuncio para o preco/frete solicitado.
- Produces: `mandatoryFreeShipping`, `quoteSource` e metadados no JSON.

- [ ] **Step 1: Escrever teste de rota falhando**

```ts
it("recota com a reputacao da rodada e ignora perfil da credencial", async () => {
  pricingResultFindUnique.mockResolvedValue({
    id: "result1",
    categoryId: "MLB123",
    cost: 50,
    taxPercent: 0,
    extraPercent: 0,
    extraFixedFee: 0,
    rawInput: "{}",
    productReview: {
      rawSpreadsheetData: JSON.stringify({
        Altura: 10, Largura: 20, Profundidade: 30, PesoBruto: 0.5
      })
    },
    pricingRun: {
      sellerReputation: "amarelo",
      project: { id: "proj1", ownerId: "u1" }
    }
  });
  const request = new Request("http://localhost/api/pricing/results/result1/simulate", {
    method: "POST",
    body: JSON.stringify({ price: 35.9, buyerFreeShipping: true })
  });
  await POST(request, { params: Promise.resolve({ id: "result1" }) });
  expect(evaluateMlPriceScenarios).toHaveBeenCalledWith(expect.objectContaining({
    price: 35.9,
    buyerFreeShipping: true,
    sellerReputation: "amarelo"
  }));
});
```

Adicionar casos 401, 404, preco invalido, dimensoes ausentes e frete obrigatorio.

- [ ] **Step 2: Escrever testes dos helpers da UI**

Substituir o helper baseado em R$ 79,90 por:

```ts
export function scenarioRequiresFreeShipping(
  scenario: { mandatoryFreeShipping?: boolean } | null | undefined
) {
  return scenario?.mandatoryFreeShipping === true;
}
```

Testar que o preco sozinho nao decide obrigatoriedade.

- [ ] **Step 3: Rodar e confirmar falha**

Run: `npx vitest run tests/pricing-simulate-route.test.ts tests/pricing-decision-table.test.ts`

Expected: FAIL porque a rota/UI ainda usam `FREE_SHIPPING_THRESHOLD`.

- [ ] **Step 4: Implementar a rota**

Usar `readMlPackageDimensions()` e:

```ts
const common = {
  categoryId: result.categoryId,
  price,
  cost: result.cost,
  taxPercent: result.taxPercent || 0,
  extraPercent: result.extraPercent || 0,
  extraFixedFee: result.extraFixedFee || 0,
  buyerFreeShipping: Boolean(body?.buyerFreeShipping),
  dimensions,
  sellerReputation: parseUiSellerReputation(result.pricingRun.sellerReputation)
};
```

Nao aplicar `price >= 79.9`.

- [ ] **Step 5: Atualizar a UI**

- O seletor de frete fica habilitado ate a resposta oficial indicar
  `mandatoryFreeShipping`.
- A troca de frete e preco dispara a recotacao existente com debounce.
- A selecao de cenario deve procurar pela combinacao
  `listingTypeId + buyerFreeShipping`, nunca apenas pelo tipo de anuncio.
- O texto deixa de afirmar que o mesmo custo e cobrado nos dois casos.
- Mostrar `Cotacao oficial ML` ou `Cotacao oficial em cache`.
- Mostrar peso faturavel e tipo de desconto nos detalhes.
- Preservar `AbortController` e `requestId` para impedir resposta velha.

- [ ] **Step 6: Rodar testes**

Run: `npx vitest run tests/pricing-simulate-route.test.ts tests/pricing-decision-table.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add 'app/api/pricing/results/[id]/simulate/route.ts' components/PricingDecisionTable.tsx tests/pricing-simulate-route.test.ts tests/pricing-decision-table.test.ts
git commit -m "feat(pricing): recotar preco e frete no simulador"
```

---

### Task 7: Planilha avulsa no mesmo motor

**Files:**
- Modify: `lib/pricing-engine.ts`
- Modify: `app/api/pricing/process/route.ts`
- Modify: `components/PricingImportForm.tsx`
- Modify: `tests/pricing-engine-catalog-resolution.test.ts`
- Create: `tests/pricing-process-official-quote.test.ts`

**Interfaces:**
- Consumes: descoberta de categoria/concorrentes existente.
- Consumes: motor do Task 3 depois que a categoria estiver resolvida.
- Produces: os mesmos snapshots oficiais usados pela geracao por projeto.

- [ ] **Step 1: Escrever teste falhando que proibe tabela**

```ts
it("usa o motor oficial depois de resolver categoria", async () => {
  calculateMlPricingScenario.mockResolvedValue({
    listingTypeId: "gold_special",
    suggestedPrice: 100,
    saleFeeAmount: 12,
    percentageFee: 12,
    fixedFeeAmount: 0,
    shippingCostAmount: 7.6,
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    quoteConfidence: "official",
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    billableWeightG: 761,
    shippingDiscountRate: 0.2,
    shippingDiscountType: "none",
    shippingPromotedAmount: 9.5,
    quoteMetadata: "{}",
    missingContext: null,
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 80.4,
    netProfit: 30.4,
    netMarginPercent: 30.4
  });
  const rowWithPackage = {
    "Nome do Produto": "Produto",
    Custo: 50,
    "Categoria ML": "MLB123",
    "Reputação vendedor": "Amarela",
    "Altura do Produto Embalado(cm)": 10,
    "Largura do Produto Embalado(cm)": 20,
    "Profundidade do produto Embalado(cm)": 30,
    PesoBruto: 0.761
  };
  const result = await calculatePricingForRow(rowWithPackage, null);
  expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({
    categoryId: "MLB123",
    sellerReputation: "amarelo",
    dimensions: { heightCm: 10, widthCm: 20, lengthCm: 30, weightG: 761 }
  }));
  expect(result.shippingCostAmount).toBe(7.6);
});
```

- [ ] **Step 2: Adicionar teste de persistencia na rota**

Exigir que `app/api/pricing/process/route.ts` crie `scenarios.create` com
`quoteSource`, reputacao e condicao de frete, e que um produto sem dimensoes
seja salvo com erro de cotacao em vez de custo zero.

- [ ] **Step 3: Rodar e confirmar falha**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts tests/pricing-process-official-quote.test.ts`

Expected: FAIL porque `pricing-engine.ts` ainda importa `shipping-tables`.

- [ ] **Step 4: Separar descoberta de calculo**

Manter categoria e concorrentes no fluxo atual. Depois de resolver
`categoryId`, delegar precificacao financeira ao motor oficial. Remover:

```ts
import { lookupShippingCost } from "@/lib/shipping-tables";
```

e toda chamada a `lookupShippingCost()`. O campo manual antigo nao pode ser
rotulado como cotacao oficial.

- [ ] **Step 5: Adicionar defaults completos no formulario avulso**

Adicionar quatro campos:

```tsx
<Input aria-label="Altura padrão da embalagem (cm)" />
<Input aria-label="Largura padrão da embalagem (cm)" />
<Input aria-label="Comprimento padrão da embalagem (cm)" />
<Input aria-label="Peso padrão da embalagem (g)" />
```

Aplicar os defaults apenas quando a linha nao trouxer o respectivo valor.

- [ ] **Step 6: Rodar testes**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts tests/pricing-process-official-quote.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/pricing-engine.ts app/api/pricing/process/route.ts components/PricingImportForm.tsx tests/pricing-engine-catalog-resolution.test.ts tests/pricing-process-official-quote.test.ts
git commit -m "refactor(pricing): unificar planilha no motor oficial"
```

---

### Task 8: Inteligencia de mercado e remocao definitiva da tabela

**Files:**
- Modify: `app/api/products/[id]/market/route.ts`
- Modify: `components/MarketIntelPanel.tsx`
- Create: `tests/no-legacy-shipping-table.test.ts`
- Delete: `tests/pricing-shipping-policy.test.ts` somente se o modulo policy for removido.
- Delete: `lib/shipping-tables.ts`
- Delete: `tests/shipping-tables.test.ts`
- Delete: `lib/pricing-shipping-policy.ts` somente se sem consumidores.
- Modify: `README.md`

**Interfaces:**
- Consumes: ultimo `PricingListingScenario` oficial do produto.
- Produces: painel de inteligencia sem reputacao verde implicita nem valor editavel apresentado como tarifa oficial.

- [ ] **Step 1: Escrever teste falhando para ausencia de tabela**

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

it("nao importa tabela local em nenhum caminho de producao", () => {
  const files = [
    "lib/ml-pricing-scenarios.ts",
    "lib/pricing-engine.ts",
    "app/api/projects/[id]/generate-ml-prices/route.ts",
    "app/api/pricing/results/[id]/simulate/route.ts",
    "app/api/pricing/process/route.ts",
    "app/api/products/[id]/market/route.ts"
  ];
  for (const file of files) {
    expect(readFileSync(file, "utf8")).not.toContain("@/lib/shipping-tables");
    expect(readFileSync(file, "utf8")).not.toContain("lookupShippingCost(");
  }
});
```

- [ ] **Step 2: Alterar a rota de mercado**

Buscar o ultimo `PricingProductResult` do `productReviewId`, incluindo
`pricingRun.sellerReputation` e `scenarios`. Retornar:

```ts
shipping: latestScenario ? {
  reputation: latestScenario.sellerReputation,
  cost: latestScenario.shippingCostAmount,
  billableWeightG: latestScenario.billableWeightG,
  buyerShippingStatus: latestScenario.buyerShippingStatus,
  mandatory: latestScenario.mandatoryFreeShipping,
  quoteSource: latestScenario.quoteSource,
  quotedAt: latestScenario.quotedAt
} : null
```

Sem snapshot, responder `shipping: null` e instruir a gerar a precificacao.

- [ ] **Step 3: Atualizar o painel**

Remover texto `tabela ML`, reputacao verde padrao e edicao manual que mistura
simulacao local com oficial. Mostrar custo, reputacao, peso faturavel, fonte e
horario do snapshot.

- [ ] **Step 4: Remover arquivos legados**

Run: `rg -n 'shipping-tables|lookupShippingCost|FREE_SHIPPING_THRESHOLD|resolveBuyerFreeShipping' --glob '!docs/**' --glob '!node_modules/**'`

Expected: apenas arquivos que serao removidos ou zero ocorrencias.

Excluir `lib/shipping-tables.ts` e `tests/shipping-tables.test.ts`. Excluir
`lib/pricing-shipping-policy.ts` e seu teste somente se a busca confirmar zero
consumidores.

- [ ] **Step 5: Atualizar documentacao**

No `README.md`, documentar que:

- a reputacao vem da rodada/projeto;
- a credencial central apenas autentica;
- `ML_QUOTE_USER_ID=23825292` e um usuario tecnico ME2;
- a cotacao usa `me2/drop_off`;
- falha/dados incompletos nao usam tabela local.

- [ ] **Step 6: Rodar testes relacionados**

Run: `npx vitest run tests/no-legacy-shipping-table.test.ts tests/pricing-decision-table.test.ts tests/pricing-engine-catalog-resolution.test.ts`

Expected: PASS; se o policy for removido, retirar seu arquivo da lista do comando.

- [ ] **Step 7: Commit**

```bash
git add app/api/products/'[id]'/market/route.ts components/MarketIntelPanel.tsx README.md tests/no-legacy-shipping-table.test.ts
git add -u lib/shipping-tables.ts tests/shipping-tables.test.ts lib/pricing-shipping-policy.ts tests/pricing-shipping-policy.test.ts
git commit -m "refactor(pricing): remover tabela local de envios"
```

---

### Task 9: Verificacao completa, EasyPanel e teste headed

**Files:**
- Modify only if verification exposes defects in files from Tasks 1–8.

**Interfaces:**
- Consumes: feature completa.
- Produces: evidencia automatizada, deploy estavel e relatorio de cenarios reais.

- [ ] **Step 1: Verificar ausencia de placeholders e tabela**

Run: `rg -n 'shipping-tables|lookupShippingCost|Tabela de Envios ML' lib app components tests --glob '!node_modules/**'`

Expected: zero ocorrencias relacionadas a esta entrega.

- [ ] **Step 2: Rodar testes focados**

Run:

```bash
npx vitest run \
  tests/ml-pricing-context.test.ts \
  tests/ml-package-dimensions.test.ts \
  tests/ml-official-pricing-quote.test.ts \
  tests/ml-pricing-scenarios.test.ts \
  tests/pricing-scenario-schema.test.ts \
  tests/generate-ml-prices-route.test.ts \
  tests/generate-ml-prices-route-engine-integration.test.ts \
  tests/pricing-simulate-route.test.ts \
  tests/pricing-decision-table.test.ts \
  tests/pricing-engine-catalog-resolution.test.ts \
  tests/pricing-process-official-quote.test.ts
```

Expected: todos PASS.

- [ ] **Step 3: Rodar suite completa**

Run: `npm test`

Expected: todos os arquivos e testes PASS, sem testes ignorados desta entrega.

- [ ] **Step 4: Validar build**

Run: `npm run build`

Expected: Prisma generate e Next build concluidos com exit code 0.

- [ ] **Step 5: Configurar EasyPanel pelo navegador visivel**

No servico web `automatruth`, definir:

```text
ML_QUOTE_USER_ID=23825292
ML_PRICING_QUOTE_TTL_MS=300000
```

Manter `Command` e `Arguments` vazios para respeitar o Dockerfile. Fazer
`Rebuild without cache` e confirmar `/api/health` HTTP 200.

- [ ] **Step 6: Executar matriz headed em producao**

Com Playwright `headless:false`, testar no minimo:

1. reputacao verde, amarela e laranja/vermelha;
2. produto de aproximadamente 500 g;
3. produto com peso faturavel acima de 15 kg;
4. precos R$ 35,90, R$ 78,99, R$ 79,00, R$ 120 e R$ 200;
5. Classico e Premium;
6. frete pago e gratis;
7. alteracoes rapidas sucessivas de preco;
8. produto sem dimensoes;
9. falha simulada da API.

Para cada caso, registrar:

```text
preco
reputacao
tipo de anuncio
frete
sale_fee_amount
shipping list_cost
recebivel
lucro
margem
quoteSource
billableWeight
discount.type
```

Comparar amostras com chamadas diretas a `listing_prices` e
`shipping_options/free`. A diferenca monetaria aceita e no maximo R$ 0,01.

- [ ] **Step 7: Confirmar comportamento financeiro**

Verificar visualmente:

- mudar preco recota comissao e envio;
- mudar frete altera recebivel/margem quando `list_cost` muda;
- valores permanecem iguais quando a API os devolve iguais;
- obrigatoriedade vem da resposta oficial;
- mudar reputacao troca o desconto/custo;
- nenhuma tela menciona tabela local ou perfil da conta central.

- [ ] **Step 8: Commit de correcoes de verificacao, se existirem**

Se algum defeito for encontrado, escrever primeiro um teste de regressao,
corrigir e executar novamente Steps 2–7. Depois:

```bash
git diff --name-only
git add -p
git commit -m "fix(pricing): corrigir regressao da cotacao oficial"
```

Se nenhuma correcao for necessaria, nao criar commit vazio.

- [ ] **Step 9: Registrar evidencia final**

Run:

```bash
git status --short
git log --oneline -10
```

Expected: somente arquivos preexistentes do usuario continuam fora de commits;
os commits das Tasks 1–8 aparecem em ordem e o navegador continua aberto.
