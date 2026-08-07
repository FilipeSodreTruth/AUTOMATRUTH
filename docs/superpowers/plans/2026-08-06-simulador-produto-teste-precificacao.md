# Simulador de Produto de Teste na Precificação (ML/TikTok/Shopee) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o usuário simular o preço de venda de um produto que ainda não existe no projeto (custo/peso/dimensão/categoria/taxas digitados na hora) em cada um dos 3 painéis de precificação, sem persistir nada no banco.

**Architecture:** 4 rotas de API novas e leves que chamam diretamente as funções de motor de cálculo já existentes (sem passar pelo pipeline completo de geração em lote) + 3 componentes de modal espelhados (um por marketplace), cada um com botão "Simular produto" no painel correspondente.

**Tech Stack:** Next.js App Router (rotas em `app/api/**/route.ts`), React client components, Prisma (só leitura, nenhuma escrita), Vitest.

## Global Constraints

- Nada persiste no banco — cada simulação é um cálculo isolado, ephemeral.
- Só modo margem (sem toggle margem/valor-desejado no simulador).
- Campos de imposto/encargo extra do modal sempre começam em branco/zerado — nunca herdam do painel de regras.
- TikTok/Shopee não pedem peso/dimensão/categoria (não afetam o cálculo desses dois hoje, confirmado lendo `lib/tiktok-pricing.ts`/`lib/shopee-pricing.ts`).
- ML chama `calculateMlPricingScenario` (`lib/ml-pricing-scenarios.ts:95`) diretamente — nunca `calculatePricingForRow` (dispararia busca de categoria automática e concorrentes reais desnecessária).
- 3 componentes de modal espelhados por marketplace, não um genérico único (convenção do projeto, CLAUDE.md seção "Convenções").
- Sem teste de componente `.tsx` (sem infraestrutura de teste de componente no repo) — cobertura via `tsc --noEmit` + checagem manual em navegador. As 4 rotas novas ganham teste de rota (vitest).
- pt-BR em tudo: mensagens de erro, rótulos de UI.
- Rotas de API sempre devolvem `NextResponse.json({ ok: boolean, ..., error?: "mensagem" })` com status HTTP condizente.

---

## Task 1: Endpoint de busca de categoria ML

**Files:**
- Create: `app/api/ml/category-search/route.ts`
- Test: `tests/ml-category-search-route.test.ts`

**Interfaces:**
- Consumes: `searchMlCategorySuggestions(query: string, limit?: number): Promise<MlCategorySuggestion[]>` de `lib/ml-pricing-category.ts:268` (já existe, não modificar). `MlCategorySuggestion = { categoryId: string; categoryName: string; categoryPath: MlCategoryPathEntry[]; domainId: string | null; domainName: string | null }`. `getSessionUser(): Promise<{id: string; email: string; role: string} | null>` de `lib/session.ts` (já existe).
- Produces: `POST /api/ml/category-search` — body `{ query: string }`, resposta de sucesso `{ ok: true, suggestions: MlCategorySuggestion[] }` (até 3 itens), usado pelo Task 5 (`MlSimulateProductModal`).

- [ ] **Step 1: Escrever o teste (falha esperada — rota ainda não existe)**

Crie `tests/ml-category-search-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));

const { searchMlCategorySuggestions } = vi.hoisted(() => ({
  searchMlCategorySuggestions: vi.fn()
}));
vi.mock("@/lib/ml-pricing-category", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ml-pricing-category")>(
    "@/lib/ml-pricing-category"
  );
  return { ...actual, searchMlCategorySuggestions };
});

import { POST } from "@/app/api/ml/category-search/route";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/ml/category-search", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  searchMlCategorySuggestions.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  searchMlCategorySuggestions.mockResolvedValue([
    {
      categoryId: "MLB123",
      categoryName: "Categoria sugerida",
      categoryPath: [],
      domainId: "MLB-TEST",
      domainName: "Teste"
    }
  ]);
});

describe("POST /api/ml/category-search", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request({ query: "blusa" }));

    expect(response.status).toBe(401);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("retorna 400 com query vazia", async () => {
    const response = await POST(request({ query: "" }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("retorna 400 sem query no corpo", async () => {
    const response = await POST(request({}));

    expect(response.status).toBe(400);
    expect(searchMlCategorySuggestions).not.toHaveBeenCalled();
  });

  it("busca e retorna as sugestões", async () => {
    const response = await POST(request({ query: "blusa térmica feminina" }));
    const body = await response.json();

    expect(searchMlCategorySuggestions).toHaveBeenCalledWith("blusa térmica feminina");
    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      suggestions: [
        {
          categoryId: "MLB123",
          categoryName: "Categoria sugerida",
          categoryPath: [],
          domainId: "MLB-TEST",
          domainName: "Teste"
        }
      ]
    });
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/ml-category-search-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/ml/category-search/route'`

- [ ] **Step 3: Implementar a rota**

Crie `app/api/ml/category-search/route.ts`:

```ts
import { NextResponse } from "next/server";
import { searchMlCategorySuggestions } from "@/lib/ml-pricing-category";
import { getSessionUser } from "@/lib/session";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => null) as { query?: unknown } | null;
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json(
      { ok: false, error: "Informe um termo de busca." },
      { status: 400 }
    );
  }

  const suggestions = await searchMlCategorySuggestions(query);
  return NextResponse.json({ ok: true, suggestions });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/ml-category-search-route.test.ts`
Expected: PASS (5 testes)

- [ ] **Step 5: Commit**

```bash
git add app/api/ml/category-search/route.ts tests/ml-category-search-route.test.ts
git commit -m "feat(pricing): endpoint de busca de categoria ML sem depender de PricingResult"
```

---

## Task 2: Rota de simulação — Mercado Livre

**Files:**
- Create: `app/api/projects/[id]/simulate-ml-price/route.ts`
- Test: `tests/simulate-ml-price-route.test.ts`

**Interfaces:**
- Consumes: `calculateMlPricingScenario(input: MlSuggestedPriceInput): Promise<CalculatedMlPricingScenario>` de `lib/ml-pricing-scenarios.ts:95`. `getMlConnectionStatus(): Promise<{connected: boolean; ...}>` de `lib/meli-client.ts:56`. `parseBrazilianNumber(value: unknown): number | null` de `lib/utils.ts:8`. `parseUiSellerReputation(value: unknown): UiSellerReputation` de `lib/ml-pricing-context.ts` (`UiSellerReputation = "verde" | "amarelo" | "laranja_vermelho"`). `getSessionUser`, `isCliente` de `lib/session.ts`. `ensureProjectAccess(user, project): Promise<boolean>` de `lib/project-context.ts`. `prisma` de `lib/prisma.ts` (`prisma.project.findUnique`).
- Produces: `POST /api/projects/[id]/simulate-ml-price` — body `{ cost, weightG, heightCm, widthCm, lengthCm, categoryId, listingTypeId, buyerFreeShipping, sellerReputation, marginPercent, taxPercent, extraPercent, extraFixedFee }` (numéricos como string formato BR), resposta de sucesso `{ ok: true, scenario: CalculatedMlPricingScenario }`. Usado pelo Task 5.

`MlSuggestedPriceInput` (tipo de entrada de `calculateMlPricingScenario`, já existe em `lib/ml-pricing-scenarios.ts`, não recriar):

```ts
type ListingTypeId = "gold_special" | "gold_pro";
type MlPriceEvaluationInput = {
  categoryId: string;
  listingTypeId: ListingTypeId;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: { heightCm: number; widthCm: number; lengthCm: number; weightG: number } | null;
  sellerReputation: "verde" | "amarelo" | "laranja_vermelho";
  pinnedShipping?: unknown;
};
type MlSuggestedPriceInput = Omit<MlPriceEvaluationInput, "price"> & {
  initialPrice: number;
  desiredMarginPercent: number;
};
```

`CalculatedMlPricingScenario` (tipo de retorno, já existe, campos relevantes pro Task 5): `suggestedPrice`, `saleFeeAmount`, `percentageFee`, `fixedFeeAmount`, `shippingCostAmount`, `netReceivable`, `netProfit`, `netMarginPercent`, `quoteConfidence: "official" | "unavailable"`, `missingContext: string | null`, `listingTypeId`, `buyerFreeShipping`, `billableWeightG`, `shippingDiscountRate`, `shippingDiscountType`, `shippingPromotedAmount`, `quoteSource`.

- [ ] **Step 1: Escrever o teste (falha esperada — rota ainda não existe)**

Crie `tests/simulate-ml-price-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique } }
}));

const { calculateMlPricingScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ml-pricing-scenarios")>(
    "@/lib/ml-pricing-scenarios"
  );
  return { ...actual, calculateMlPricingScenario };
});

const { getMlConnectionStatus } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ getMlConnectionStatus }));

import { POST } from "@/app/api/projects/[id]/simulate-ml-price/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };

const validBody = {
  cost: "50,00",
  weightG: "500",
  heightCm: "10",
  widthCm: "12",
  lengthCm: "20",
  categoryId: "MLB123",
  categoryName: "Categoria teste",
  listingTypeId: "gold_special",
  buyerFreeShipping: false,
  sellerReputation: "verde",
  marginPercent: "20",
  taxPercent: "0",
  extraPercent: "0",
  extraFixedFee: "0"
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/projects/project-1/simulate-ml-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  calculateMlPricingScenario.mockReset();
  getMlConnectionStatus.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  getMlConnectionStatus.mockResolvedValue({ connected: true });
  calculateMlPricingScenario.mockResolvedValue({
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 14,
    percentageFee: 12,
    fixedFeeAmount: 5,
    shippingCostAmount: 7,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: null,
    quoteSource: "official_api",
    quotedAt: "2026-08-06T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: "{}",
    suggestedPrice: 120,
    quoteConfidence: "official",
    taxAmount: 0,
    extraFeeAmount: 0,
    netReceivable: 99,
    netProfit: 49,
    netMarginPercent: 20
  });
});

describe("POST /api/projects/[id]/simulate-ml-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(403);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 404 quando o projeto não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(404);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it.each([
    ["cost", "0"],
    ["weightG", "0"],
    ["heightCm", "0"],
    ["widthCm", "0"],
    ["lengthCm", "abc"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 400 quando categoryId está vazio", async () => {
    const response = await POST(
      request({ ...validBody, categoryId: "" }),
      context
    );

    expect(response.status).toBe(400);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("retorna 400 quando o Mercado Livre não está conectado, sem chamar o motor de cálculo", async () => {
    getMlConnectionStatus.mockResolvedValue({ connected: false });

    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("Mercado Livre não conectado");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("chama calculateMlPricingScenario com os campos convertidos e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(calculateMlPricingScenario).toHaveBeenCalledWith({
      categoryId: "MLB123",
      listingTypeId: "gold_special",
      cost: 50,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      buyerFreeShipping: false,
      dimensions: { heightCm: 10, widthCm: 12, lengthCm: 20, weightG: 500 },
      sellerReputation: "verde",
      initialPrice: 100,
      desiredMarginPercent: 20
    });
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.scenario.suggestedPrice).toBe(120);
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-ml-price-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/projects/[id]/simulate-ml-price/route'`

- [ ] **Step 3: Implementar a rota**

Crie `app/api/projects/[id]/simulate-ml-price/route.ts`:

```ts
import { NextResponse } from "next/server";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { parseUiSellerReputation, type UiSellerReputation } from "@/lib/ml-pricing-context";
import { calculateMlPricingScenario } from "@/lib/ml-pricing-scenarios";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

function readPositiveNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function readNonNegativeNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto não encontrado." }, { status: 404 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  const cost = readPositiveNumber(body.cost);
  const weightG = readPositiveNumber(body.weightG);
  const heightCm = readPositiveNumber(body.heightCm);
  const widthCm = readPositiveNumber(body.widthCm);
  const lengthCm = readPositiveNumber(body.lengthCm);
  const categoryId = typeof body.categoryId === "string" ? body.categoryId.trim() : "";
  const marginPercent = readNonNegativeNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readNonNegativeNumber(body.extraFixedFee);

  if (
    cost == null || weightG == null || heightCm == null || widthCm == null || lengthCm == null ||
    !categoryId ||
    marginPercent == null || taxPercent == null || extraPercent == null || extraFixedFee == null
  ) {
    return NextResponse.json(
      { ok: false, error: "Preencha custo, peso, dimensões, categoria e taxas com valores válidos." },
      { status: 400 }
    );
  }

  const listingTypeId = body.listingTypeId === "gold_pro" ? "gold_pro" : "gold_special";
  const buyerFreeShipping = body.buyerFreeShipping === true;
  const sellerReputation: UiSellerReputation = parseUiSellerReputation(body.sellerReputation);

  const connection = await getMlConnectionStatus();
  if (!connection.connected) {
    return NextResponse.json(
      { ok: false, error: "Mercado Livre não conectado. Conecte em /settings antes de simular." },
      { status: 400 }
    );
  }

  const scenario = await calculateMlPricingScenario({
    categoryId,
    listingTypeId,
    cost,
    taxPercent,
    extraPercent,
    extraFixedFee,
    buyerFreeShipping,
    dimensions: { heightCm, widthCm, lengthCm, weightG },
    sellerReputation,
    initialPrice: Math.max(cost * 2, 10),
    desiredMarginPercent: marginPercent
  });

  return NextResponse.json({ ok: true, scenario });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-ml-price-route.test.ts`
Expected: PASS (9 testes)

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/\[id\]/simulate-ml-price/route.ts tests/simulate-ml-price-route.test.ts
git commit -m "feat(pricing): rota de simulacao de preco ML para produto de teste"
```

---

## Task 3: Rota de simulação — TikTok Shop

**Files:**
- Create: `app/api/projects/[id]/simulate-tiktok-price/route.ts`
- Test: `tests/simulate-tiktok-price-route.test.ts`

**Interfaces:**
- Consumes: `findMinimumTikTokPrice(input: TikTokTargetInput): TikTokScenario` de `lib/tiktok-pricing.ts:139` (lança `RangeError` se a margem for inalcançável). `moneyToCents(value: number, fieldName: string): number` e `percentToBasisPoints(value: number, fieldName: string): number` de `lib/marketplace-pricing.ts` (lançam `RangeError` se negativo/não-finito).
- Produces: `POST /api/projects/[id]/simulate-tiktok-price` — body `{ cost, marginPercent, taxPercent, extraPercent, extraFixedFee }` (strings formato BR), resposta de sucesso `{ ok: true, scenario: TikTokScenario }`. Usado pelo Task 6.

`TikTokTargetInput`/`TikTokScenario` (já existem em `lib/tiktok-pricing.ts`, não recriar):

```ts
type TikTokTargetInput = {
  costCents: number;
  taxBps?: number;
  extraPercentBps?: number;
  extraFixedCents?: number;
  desiredMarginBps: number;
  minimumPriceCents?: number;
};
type TikTokScenario = {
  priceCents: number;
  costCents: number;
  fees: { percentBps: number; percentFeeCents: number; fixedFeeCents: number; totalFeeCents: number };
  shippingServiceFeeCents: number;
  taxCents: number;
  extraPercentCents: number;
  extraFixedCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  policyVersion: "tiktok-br-2026-07";
};
```

- [ ] **Step 1: Escrever o teste (falha esperada — rota ainda não existe)**

Crie `tests/simulate-tiktok-price-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique } }
}));

const { findMinimumTikTokPrice } = vi.hoisted(() => ({
  findMinimumTikTokPrice: vi.fn()
}));
vi.mock("@/lib/tiktok-pricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/tiktok-pricing")>(
    "@/lib/tiktok-pricing"
  );
  return { ...actual, findMinimumTikTokPrice };
});

import { POST } from "@/app/api/projects/[id]/simulate-tiktok-price/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };

const validBody = {
  cost: "50,00",
  marginPercent: "20",
  taxPercent: "0",
  extraPercent: "0",
  extraFixedFee: "0"
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/projects/project-1/simulate-tiktok-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

const scenario = {
  priceCents: 12_000,
  costCents: 5_000,
  fees: { percentBps: 1000, percentFeeCents: 1200, fixedFeeCents: 400, totalFeeCents: 1600 },
  shippingServiceFeeCents: 0,
  taxCents: 0,
  extraPercentCents: 0,
  extraFixedCents: 0,
  totalDeductionsCents: 1600,
  netReceivableCents: 10_400,
  profitCents: 5_400,
  marginBps: 4500,
  policyVersion: "tiktok-br-2026-07"
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  findMinimumTikTokPrice.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  findMinimumTikTokPrice.mockReturnValue(scenario as never);
});

describe("POST /api/projects/[id]/simulate-tiktok-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(findMinimumTikTokPrice).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(403);
  });

  it("retorna 404 quando o projeto não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(404);
  });

  it.each([
    ["cost", "0"],
    ["marginPercent", "-1"],
    ["taxPercent", "abc"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );

    expect(response.status).toBe(400);
    expect(findMinimumTikTokPrice).not.toHaveBeenCalled();
  });

  it("retorna 400 quando a margem é inalcançável (RangeError)", async () => {
    findMinimumTikTokPrice.mockImplementation(() => {
      throw new RangeError("Margem de 999999 bps inalcançável até 100000000 centavos");
    });

    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("inalcançável");
  });

  it("converte os campos pra centavos/bps, chama o motor e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(findMinimumTikTokPrice).toHaveBeenCalledWith({
      costCents: 5000,
      desiredMarginBps: 2000,
      taxBps: 0,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, scenario });
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-tiktok-price-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/projects/[id]/simulate-tiktok-price/route'`

- [ ] **Step 3: Implementar a rota**

Crie `app/api/projects/[id]/simulate-tiktok-price/route.ts`:

```ts
import { NextResponse } from "next/server";
import { moneyToCents, percentToBasisPoints } from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { findMinimumTikTokPrice } from "@/lib/tiktok-pricing";
import { parseBrazilianNumber } from "@/lib/utils";

function readPositiveNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function readNonNegativeNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto não encontrado." }, { status: 404 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  const cost = readPositiveNumber(body.cost);
  const marginPercent = readPositiveNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readNonNegativeNumber(body.extraFixedFee);

  if (
    cost == null || marginPercent == null ||
    taxPercent == null || extraPercent == null || extraFixedFee == null
  ) {
    return NextResponse.json(
      { ok: false, error: "Preencha custo, margem e taxas com valores válidos." },
      { status: 400 }
    );
  }

  try {
    const scenario = findMinimumTikTokPrice({
      costCents: moneyToCents(cost, "cost"),
      desiredMarginBps: percentToBasisPoints(marginPercent, "marginPercent"),
      taxBps: percentToBasisPoints(taxPercent, "taxPercent"),
      extraPercentBps: percentToBasisPoints(extraPercent, "extraPercent"),
      extraFixedCents: moneyToCents(extraFixedFee, "extraFixedFee")
    });
    return NextResponse.json({ ok: true, scenario });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    throw error;
  }
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-tiktok-price-route.test.ts`
Expected: PASS (8 testes)

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/\[id\]/simulate-tiktok-price/route.ts tests/simulate-tiktok-price-route.test.ts
git commit -m "feat(pricing): rota de simulacao de preco TikTok Shop para produto de teste"
```

---

## Task 4: Rota de simulação — Shopee

**Files:**
- Create: `app/api/projects/[id]/simulate-shopee-price/route.ts`
- Test: `tests/simulate-shopee-price-route.test.ts`

**Interfaces:**
- Consumes: `findMinimumShopeePrice(input: ShopeeTargetInput): ShopeeScenario` de `lib/shopee-pricing.ts:145` (lança `RangeError` se a margem for inalcançável). `ShopeeSellerType = "cnpj" | "cpf_under_450" | "cpf_over_450"` exportado de `lib/shopee-pricing.ts`. `prisma.projectMarketplaceConfig.findUnique({ where: { projectId_marketplace: { projectId, marketplace: "shopee" } } })` (mesmo padrão de `generate-shopee-prices/route.ts:248-255`).
- Produces: `POST /api/projects/[id]/simulate-shopee-price` — body `{ cost, marginPercent, taxPercent, extraPercent, extraFixedFee, sellerType? }`, resposta de sucesso `{ ok: true, scenario: ShopeeScenario }`. Usado pelo Task 7.

`ShopeeTargetInput`/`ShopeeScenario` (já existem em `lib/shopee-pricing.ts`, não recriar):

```ts
type ShopeeTargetInput = {
  costCents: number;
  sellerType?: "cnpj" | "cpf_under_450" | "cpf_over_450";
  taxBps?: number;
  extraPercentBps?: number;
  extraFixedCents?: number;
  sellerShippingCostCents?: number;
  desiredMarginBps: number;
  minimumPriceCents?: number;
};
type ShopeeScenario = {
  priceCents: number;
  costCents: number;
  fees: { percentBps: number; percentFeeCents: number; fixedFeeCents: number; cpfExtraCents: number; totalFeeCents: number; pixSubsidyBps: number };
  taxCents: number;
  extraPercentCents: number;
  extraFixedCents: number;
  sellerShippingCostCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  policyVersion: "shopee-br-2026-03";
};
```

- [ ] **Step 1: Escrever o teste (falha esperada — rota ainda não existe)**

Crie `tests/simulate-shopee-price-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique, configFindUnique } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  configFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique }
  }
}));

const { findMinimumShopeePrice } = vi.hoisted(() => ({
  findMinimumShopeePrice: vi.fn()
}));
vi.mock("@/lib/shopee-pricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/shopee-pricing")>(
    "@/lib/shopee-pricing"
  );
  return { ...actual, findMinimumShopeePrice };
});

import { POST } from "@/app/api/projects/[id]/simulate-shopee-price/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };

const validBody = {
  cost: "50,00",
  marginPercent: "20",
  taxPercent: "0",
  extraPercent: "0",
  extraFixedFee: "0"
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/projects/project-1/simulate-shopee-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

const scenario = {
  priceCents: 12_000,
  costCents: 5_000,
  fees: { percentBps: 1400, percentFeeCents: 1680, fixedFeeCents: 0, cpfExtraCents: 0, totalFeeCents: 1680, pixSubsidyBps: 0 },
  taxCents: 0,
  extraPercentCents: 0,
  extraFixedCents: 0,
  sellerShippingCostCents: 0,
  totalDeductionsCents: 1680,
  netReceivableCents: 10_320,
  profitCents: 5_320,
  marginBps: 4433,
  policyVersion: "shopee-br-2026-03"
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  configFindUnique.mockReset();
  findMinimumShopeePrice.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  configFindUnique.mockResolvedValue({ sellerType: "cpf_under_450" });
  findMinimumShopeePrice.mockReturnValue(scenario as never);
});

describe("POST /api/projects/[id]/simulate-shopee-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(findMinimumShopeePrice).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(403);
  });

  it("retorna 404 quando o projeto não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(404);
  });

  it.each([
    ["cost", "0"],
    ["marginPercent", "-1"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );

    expect(response.status).toBe(400);
    expect(findMinimumShopeePrice).not.toHaveBeenCalled();
  });

  it("retorna 400 quando a margem é inalcançável (RangeError)", async () => {
    findMinimumShopeePrice.mockImplementation(() => {
      throw new RangeError("Margem inalcançável");
    });

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(400);
  });

  it("usa o sellerType explícito do corpo quando informado, sem consultar a config do projeto", async () => {
    await POST(request({ ...validBody, sellerType: "cnpj" }), context);

    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cnpj" })
    );
  });

  it("usa o sellerType da config do projeto quando ausente no corpo", async () => {
    await POST(request(validBody), context);

    expect(configFindUnique).toHaveBeenCalledWith({
      where: { projectId_marketplace: { projectId: "project-1", marketplace: "shopee" } }
    });
    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cpf_under_450" })
    );
  });

  it("usa 'cnpj' como default quando a config do projeto não existe", async () => {
    configFindUnique.mockResolvedValue(null);

    await POST(request(validBody), context);

    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cnpj" })
    );
  });

  it("converte os campos pra centavos/bps e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(findMinimumShopeePrice).toHaveBeenCalledWith({
      costCents: 5000,
      sellerType: "cpf_under_450",
      desiredMarginBps: 2000,
      taxBps: 0,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, scenario });
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-shopee-price-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/projects/[id]/simulate-shopee-price/route'`

- [ ] **Step 3: Implementar a rota**

Crie `app/api/projects/[id]/simulate-shopee-price/route.ts`:

```ts
import { NextResponse } from "next/server";
import { moneyToCents, percentToBasisPoints } from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { findMinimumShopeePrice, type ShopeeSellerType } from "@/lib/shopee-pricing";
import { parseBrazilianNumber } from "@/lib/utils";

const SHOPEE_SELLER_TYPES = new Set<ShopeeSellerType>([
  "cnpj",
  "cpf_under_450",
  "cpf_over_450"
]);

function readPositiveNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function readNonNegativeNumber(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

function readSellerType(value: unknown): ShopeeSellerType | null {
  return SHOPEE_SELLER_TYPES.has(value as ShopeeSellerType) ? (value as ShopeeSellerType) : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto não encontrado." }, { status: 404 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  const cost = readPositiveNumber(body.cost);
  const marginPercent = readPositiveNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readNonNegativeNumber(body.extraFixedFee);

  if (
    cost == null || marginPercent == null ||
    taxPercent == null || extraPercent == null || extraFixedFee == null
  ) {
    return NextResponse.json(
      { ok: false, error: "Preencha custo, margem e taxas com valores válidos." },
      { status: 400 }
    );
  }

  let sellerType = readSellerType(body.sellerType);
  if (!sellerType) {
    const config = await prisma.projectMarketplaceConfig.findUnique({
      where: { projectId_marketplace: { projectId: id, marketplace: "shopee" } }
    });
    sellerType = readSellerType(config?.sellerType) ?? "cnpj";
  }

  try {
    const scenario = findMinimumShopeePrice({
      costCents: moneyToCents(cost, "cost"),
      sellerType,
      desiredMarginBps: percentToBasisPoints(marginPercent, "marginPercent"),
      taxBps: percentToBasisPoints(taxPercent, "taxPercent"),
      extraPercentBps: percentToBasisPoints(extraPercent, "extraPercent"),
      extraFixedCents: moneyToCents(extraFixedFee, "extraFixedFee")
    });
    return NextResponse.json({ ok: true, scenario });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    throw error;
  }
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-shopee-price-route.test.ts`
Expected: PASS (10 testes)

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/\[id\]/simulate-shopee-price/route.ts tests/simulate-shopee-price-route.test.ts
git commit -m "feat(pricing): rota de simulacao de preco Shopee para produto de teste"
```

---

## Task 5: Modal de simulação — Mercado Livre

**Files:**
- Create: `components/MlSimulateProductModal.tsx`
- Modify: `components/MlPricingPanel.tsx` (adiciona botão + renderiza o modal)

**Interfaces:**
- Consumes: `POST /api/ml/category-search` (Task 1), `POST /api/projects/[id]/simulate-ml-price` (Task 2). `feeLabel`, `listingTypePresentation`, `scenarioMetadataPresentation`, `unavailableScenarioMessage` exportados de `components/PricingDecisionTable.tsx`. `money`, `parseBrazilianNumber` de `lib/utils.ts`. `Button`, `Input` de `components/ui`.
- Produces: `export function MlSimulateProductModal({ projectId, onClose }: { projectId: string; onClose: () => void })` — componente client, renderizado condicionalmente por `MlPricingPanel`.

- [ ] **Step 1: Criar o componente do modal**

Crie `components/MlSimulateProductModal.tsx`:

```tsx
"use client";

import { useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import {
  feeLabel,
  listingTypePresentation,
  scenarioMetadataPresentation,
  unavailableScenarioMessage
} from "@/components/PricingDecisionTable";
import { money, parseBrazilianNumber } from "@/lib/utils";

type MlCategorySuggestion = {
  categoryId: string;
  categoryName: string;
  categoryPath: Array<{ id: string; name: string }>;
};

type SimulatedScenario = {
  suggestedPrice: number | null;
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
  quoteConfidence: "official" | "unavailable";
  missingContext: string | null;
  listingTypeId: string;
  buyerFreeShipping: boolean;
  quoteSource: string | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
};

function percent(value: number | null) {
  return typeof value === "number" ? `${value.toFixed(0)}%` : "--";
}

function profitTone(profit: number | null) {
  return profit != null && profit <= 0 ? "var(--danger)" : "var(--ok)";
}

function categoryBreadcrumb(suggestion: MlCategorySuggestion) {
  return suggestion.categoryPath.length > 0
    ? suggestion.categoryPath.map((entry) => entry.name).join(" > ")
    : suggestion.categoryName || "Categoria sem nome";
}

export function MlSimulateProductModal({
  projectId,
  onClose
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [productName, setProductName] = useState("");
  const [cost, setCost] = useState("");
  const [weightG, setWeightG] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [widthCm, setWidthCm] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [extraPercent, setExtraPercent] = useState("");
  const [extraFixedFee, setExtraFixedFee] = useState("");
  const [listingTypeId, setListingTypeId] = useState<"gold_special" | "gold_pro">("gold_special");
  const [buyerFreeShipping, setBuyerFreeShipping] = useState(false);
  const [sellerReputation, setSellerReputation] = useState("verde");

  const [categoryQuery, setCategoryQuery] = useState("");
  const [categorySuggestions, setCategorySuggestions] = useState<MlCategorySuggestion[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [searchingCategory, setSearchingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");

  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState<SimulatedScenario | null>(null);

  async function searchCategory() {
    if (!categoryQuery.trim()) return;
    setSearchingCategory(true);
    setCategoryError("");
    try {
      const response = await fetch("/api/ml/category-search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: categoryQuery })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível buscar categorias.");
      }
      setCategorySuggestions(data.suggestions || []);
    } catch (caught) {
      setCategoryError(caught instanceof Error ? caught.message : "Não foi possível buscar categorias.");
    } finally {
      setSearchingCategory(false);
    }
  }

  function selectCategory(suggestion: MlCategorySuggestion) {
    setCategoryId(suggestion.categoryId);
    setCategoryName(suggestion.categoryName);
  }

  async function simulate() {
    setSimulating(true);
    setError("");
    setScenario(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-ml-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cost,
          weightG,
          heightCm,
          widthCm,
          lengthCm,
          categoryId,
          categoryName,
          listingTypeId,
          buyerFreeShipping,
          sellerReputation,
          marginPercent,
          taxPercent,
          extraPercent,
          extraFixedFee
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      setSimulating(false);
    }
  }

  const metadata = scenario ? scenarioMetadataPresentation(scenario) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Simular produto Mercado Livre"
    >
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-card border shadow-xl"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Simular produto — Mercado Livre</h3>
          <button
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)" }}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">
          <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do produto (opcional)
            <Input className="mt-1 h-9 w-full" value={productName} onChange={(e) => setProductName(e.target.value)} />
          </label>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Custo (R$)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="59,90" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Peso (g)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={weightG} onChange={(e) => setWeightG(e.target.value)} placeholder="500" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Altura (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Largura (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={widthCm} onChange={(e) => setWidthCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Comprimento (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={lengthCm} onChange={(e) => setLengthCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Reputação
              <Select className="mt-1 h-9 w-full" value={sellerReputation} onChange={(e) => setSellerReputation(e.target.value)}>
                <option value="verde">Verde / Sem reputação</option>
                <option value="amarelo">Amarela</option>
                <option value="laranja_vermelho">Laranja / Vermelha</option>
              </Select>
            </label>
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>Categoria Mercado Livre</p>
            {categoryId ? (
              <div className="mt-1 flex items-center justify-between rounded-control border px-3 py-2 text-sm" style={{ borderColor: "var(--line)" }}>
                <span style={{ color: "var(--ink)" }}>{categoryName} · {categoryId}</span>
                <Button variant="secondary" className="h-8 px-3" onClick={() => { setCategoryId(""); setCategoryName(""); }}>
                  Trocar
                </Button>
              </div>
            ) : (
              <>
                <form
                  className="mt-1 flex flex-wrap items-center gap-2"
                  onSubmit={(event) => { event.preventDefault(); void searchCategory(); }}
                >
                  <label className="relative min-w-48 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={14} style={{ color: "var(--muted)" }} />
                    <Input
                      aria-label="Buscar categoria no Mercado Livre"
                      className="h-9 w-full pl-8 text-sm"
                      placeholder="Buscar categoria (ex.: blusa térmica feminina)"
                      value={categoryQuery}
                      onChange={(e) => setCategoryQuery(e.target.value)}
                    />
                  </label>
                  <Button type="submit" variant="secondary" className="h-9 px-3" disabled={searchingCategory || !categoryQuery.trim()}>
                    {searchingCategory ? <Loader2 size={15} className="animate-spin" /> : "Buscar"}
                  </Button>
                </form>
                {categorySuggestions.length > 0 && (
                  <div className="mt-2 grid gap-2">
                    {categorySuggestions.map((suggestion) => (
                      <button
                        key={suggestion.categoryId}
                        type="button"
                        className="flex items-start gap-3 rounded-control border px-3 py-2 text-left text-sm"
                        style={{ borderColor: "var(--line)" }}
                        onClick={() => selectCategory(suggestion)}
                      >
                        <span className="font-medium" style={{ color: "var(--ink)" }}>{categoryBreadcrumb(suggestion)}</span>
                        <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>{suggestion.categoryId}</span>
                      </button>
                    ))}
                  </div>
                )}
                {categoryError && <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{categoryError}</p>}
              </>
            )}
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>Tipo de anúncio</p>
            <div className="mt-1 flex h-10 w-full max-w-sm rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
              <button
                type="button"
                onClick={() => setListingTypeId("gold_special")}
                className="flex-1 rounded px-3 text-sm font-semibold"
                style={{ background: listingTypeId === "gold_special" ? "var(--ink)" : "transparent", color: listingTypeId === "gold_special" ? "var(--panel)" : "var(--muted)" }}
              >
                Clássico
              </button>
              <button
                type="button"
                onClick={() => setListingTypeId("gold_pro")}
                className="flex-1 rounded px-3 text-sm font-semibold"
                style={{ background: listingTypeId === "gold_pro" ? "var(--ink)" : "transparent", color: listingTypeId === "gold_pro" ? "var(--panel)" : "var(--muted)" }}
              >
                Premium
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Frete para comprador
              <Select className="mt-1 h-9 w-full" value={buyerFreeShipping ? "gratis" : "pago"} onChange={(e) => setBuyerFreeShipping(e.target.value === "gratis")}>
                <option value="pago">Pago pelo comprador</option>
                <option value="gratis">Frete grátis</option>
              </Select>
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Margem % desejada
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} placeholder="20" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Imposto %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra R$
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} placeholder="0" />
            </label>
          </div>

          <Button className="mt-4" onClick={simulate} disabled={simulating}>
            {simulating ? <Loader2 size={16} className="animate-spin" /> : null}
            {simulating ? "Simulando..." : "Simular"}
          </Button>

          {error && <p className="mt-3 text-sm" style={{ color: "var(--danger)" }} role="alert">{error}</p>}

          {scenario && metadata && (
            <div className="mt-4 border p-4" style={{ borderColor: scenario.quoteConfidence === "unavailable" ? "var(--warn)" : "var(--ok)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
                  {listingTypePresentation(scenario.listingTypeId).label}
                </span>
                <span className="text-xs" style={{ color: "var(--muted)" }}>{metadata.source}</span>
              </div>
              {scenario.netProfit != null ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Preço sugerido</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(scenario.suggestedPrice)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Comissão ML</p>
                    <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>
                      {feeLabel(scenario.saleFeeAmount, scenario.percentageFee, scenario.fixedFeeAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Custo dos Envios ML</p>
                    <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{money(scenario.shippingCostAmount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Você recebe</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(scenario.netReceivable)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Lucro líquido</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: profitTone(scenario.netProfit) }}>{money(scenario.netProfit)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Margem</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: profitTone(scenario.netProfit) }}>{percent(scenario.netMarginPercent)}</p>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
                  Cotação indisponível: {unavailableScenarioMessage(scenario.missingContext)}
                </p>
              )}
              <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
                Peso faturável: {metadata.weight} · Desconto de frete: {metadata.discount}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 3: Adicionar botão + wiring no `MlPricingPanel`**

Em `components/MlPricingPanel.tsx`:

Adicione o import no topo (junto aos demais imports):

```ts
import { MlSimulateProductModal } from "@/components/MlSimulateProductModal";
```

Adicione o estado, logo após a linha `const [message, setMessage] = useState("");` (linha 54):

```ts
const [simulatorOpen, setSimulatorOpen] = useState(false);
```

Adicione o botão "Simular produto" logo após o botão "Gerar precificação" (após a linha 215, `</Button>`, antes do `<a` de download):

```tsx
<Button variant="secondary" onClick={() => setSimulatorOpen(true)}>
  Simular produto
</Button>
```

Adicione a renderização condicional do modal, logo antes do fechamento da `<section>` (após a linha `{message && ...}`, antes de `</section>`):

```tsx
{simulatorOpen && (
  <MlSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
)}
```

- [ ] **Step 4: Verificar que compila e rodar a suíte completa**

Run: `npx tsc --noEmit && npx vitest run`
Expected: `tsc` sem erros; suíte inteira passando (nenhum teste deveria ter sido afetado por essa mudança de UI)

- [ ] **Step 5: Checagem manual no navegador**

Run: `npm run dev`, abrir um projeto com marketplace ML em `/precificacao`, clicar "Simular produto", preencher custo/peso/dimensões/margem, buscar e escolher uma categoria, clicar "Simular" e confirmar que o resultado aparece com os rótulos "Comissão ML"/"Custo dos Envios ML"/"Você recebe"/"Lucro líquido"/"Margem". Fechar o modal e reabrir — confirmar que o formulário reinicia limpo (nada persiste entre aberturas, já que o componente inteiro é desmontado ao fechar).

- [ ] **Step 6: Commit**

```bash
git add components/MlSimulateProductModal.tsx components/MlPricingPanel.tsx
git commit -m "feat(pricing): modal de simulacao de produto de teste no painel ML"
```

---

## Task 6: Modal de simulação — TikTok Shop

**Files:**
- Create: `components/TikTokSimulateProductModal.tsx`
- Modify: `components/TikTokPricingPanel.tsx` (adiciona botão + renderiza o modal)

**Interfaces:**
- Consumes: `POST /api/projects/[id]/simulate-tiktok-price` (Task 3). `money` de `lib/utils.ts`. `Button`, `Input` de `components/ui`.
- Produces: `export function TikTokSimulateProductModal({ projectId, onClose }: { projectId: string; onClose: () => void })`.

- [ ] **Step 1: Criar o componente do modal**

Crie `components/TikTokSimulateProductModal.tsx`:

```tsx
"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { money } from "@/lib/utils";

type SimulatedScenario = {
  priceCents: number;
  fees: { totalFeeCents: number };
  shippingServiceFeeCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
};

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

export function TikTokSimulateProductModal({
  projectId,
  onClose
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [productName, setProductName] = useState("");
  const [cost, setCost] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [extraPercent, setExtraPercent] = useState("");
  const [extraFixedFee, setExtraFixedFee] = useState("");

  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState<SimulatedScenario | null>(null);

  async function simulate() {
    setSimulating(true);
    setError("");
    setScenario(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-tiktok-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost, marginPercent, taxPercent, extraPercent, extraFixedFee })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Simular produto TikTok Shop"
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-card border shadow-xl"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Simular produto — TikTok Shop</h3>
          <button
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)" }}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">
          <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do produto (opcional)
            <Input className="mt-1 h-9 w-full" value={productName} onChange={(e) => setProductName(e.target.value)} />
          </label>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Custo (R$)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="59,90" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Margem % desejada
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} placeholder="20" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Imposto %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra R$
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} placeholder="0" />
            </label>
          </div>

          <Button className="mt-4" onClick={simulate} disabled={simulating}>
            {simulating ? <Loader2 size={16} className="animate-spin" /> : null}
            {simulating ? "Simulando..." : "Simular"}
          </Button>

          {error && <p className="mt-3 text-sm" style={{ color: "var(--danger)" }} role="alert">{error}</p>}

          {scenario && (
            <div className="mt-4 border p-4" style={{ borderColor: "var(--ok)" }}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Preço recomendado</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.priceCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Taxas</p>
                  <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.totalDeductionsCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Você recebe</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.netReceivableCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Lucro</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{moneyFromCents(scenario.profitCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Margem</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{percentFromBps(scenario.marginBps)}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 3: Adicionar botão + wiring no `TikTokPricingPanel`**

Em `components/TikTokPricingPanel.tsx`:

Adicione o import no topo:

```ts
import { TikTokSimulateProductModal } from "@/components/TikTokSimulateProductModal";
```

Adicione o estado, logo após `const [generationMessage, setGenerationMessage] = useState("");` (linha 25):

```ts
const [simulatorOpen, setSimulatorOpen] = useState(false);
```

Adicione o botão "Simular produto" logo após o botão "Gerar precificação TikTok Shop" (após a linha 175, `</Button>`, antes do `{mode === "manual" && ...}`):

```tsx
<Button variant="secondary" onClick={() => setSimulatorOpen(true)}>
  Simular produto
</Button>
```

Adicione a renderização condicional do modal, logo antes do fechamento da `<section>` (após o bloco `{generationMessage && ...}`, antes de `</section>`):

```tsx
{simulatorOpen && (
  <TikTokSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
)}
```

- [ ] **Step 4: Verificar que compila e rodar a suíte completa**

Run: `npx tsc --noEmit && npx vitest run`
Expected: `tsc` sem erros; suíte inteira passando

- [ ] **Step 5: Checagem manual no navegador**

Run: `npm run dev`, abrir um projeto com marketplace TikTok Shop em `/precificacao`, clicar "Simular produto", preencher custo/margem/imposto/encargos, clicar "Simular" e confirmar o resultado com os rótulos "Preço recomendado"/"Taxas"/"Você recebe"/"Lucro"/"Margem".

- [ ] **Step 6: Commit**

```bash
git add components/TikTokSimulateProductModal.tsx components/TikTokPricingPanel.tsx
git commit -m "feat(pricing): modal de simulacao de produto de teste no painel TikTok Shop"
```

---

## Task 7: Modal de simulação — Shopee

**Files:**
- Create: `components/ShopeeSimulateProductModal.tsx`
- Modify: `components/ShopeePricingPanel.tsx` (adiciona botão + renderiza o modal)

**Interfaces:**
- Consumes: `POST /api/projects/[id]/simulate-shopee-price` (Task 4). `money` de `lib/utils.ts`. `Button`, `Input`, `Select` de `components/ui`.
- Produces: `export function ShopeeSimulateProductModal({ projectId, onClose }: { projectId: string; onClose: () => void })`.

- [ ] **Step 1: Criar o componente do modal**

Crie `components/ShopeeSimulateProductModal.tsx`:

```tsx
"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { money } from "@/lib/utils";

type SimulatedScenario = {
  priceCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
};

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

export function ShopeeSimulateProductModal({
  projectId,
  onClose
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [productName, setProductName] = useState("");
  const [cost, setCost] = useState("");
  const [sellerType, setSellerType] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [extraPercent, setExtraPercent] = useState("");
  const [extraFixedFee, setExtraFixedFee] = useState("");

  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState<SimulatedScenario | null>(null);

  async function simulate() {
    setSimulating(true);
    setError("");
    setScenario(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-shopee-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cost,
          marginPercent,
          taxPercent,
          extraPercent,
          extraFixedFee,
          ...(sellerType ? { sellerType } : {})
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Simular produto Shopee"
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-card border shadow-xl"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Simular produto — Shopee</h3>
          <button
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)" }}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">
          <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do produto (opcional)
            <Input className="mt-1 h-9 w-full" value={productName} onChange={(e) => setProductName(e.target.value)} />
          </label>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Custo (R$)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="59,90" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Tipo de vendedor
              <Select className="mt-1 h-9 w-full" value={sellerType} onChange={(e) => setSellerType(e.target.value)}>
                <option value="">Usar config. do projeto</option>
                <option value="cnpj">CNPJ</option>
                <option value="cpf_under_450">CPF até 450 pedidos em 90 dias</option>
                <option value="cpf_over_450">CPF acima de 450 pedidos em 90 dias</option>
              </Select>
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Margem % desejada
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} placeholder="20" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Imposto %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra R$
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} placeholder="0" />
            </label>
          </div>

          <Button className="mt-4" onClick={simulate} disabled={simulating}>
            {simulating ? <Loader2 size={16} className="animate-spin" /> : null}
            {simulating ? "Simulando..." : "Simular"}
          </Button>

          {error && <p className="mt-3 text-sm" style={{ color: "var(--danger)" }} role="alert">{error}</p>}

          {scenario && (
            <div className="mt-4 border p-4" style={{ borderColor: "var(--ok)" }}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Preço recomendado</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.priceCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Taxas</p>
                  <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.totalDeductionsCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Você recebe</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.netReceivableCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Lucro</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{moneyFromCents(scenario.profitCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Margem</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{percentFromBps(scenario.marginBps)}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 3: Adicionar botão + wiring no `ShopeePricingPanel`**

Em `components/ShopeePricingPanel.tsx`:

Adicione o import no topo:

```ts
import { ShopeeSimulateProductModal } from "@/components/ShopeeSimulateProductModal";
```

Adicione o estado, logo após `const [generationMessage, setGenerationMessage] = useState("");` (linha 51):

```ts
const [simulatorOpen, setSimulatorOpen] = useState(false);
```

Adicione o botão "Simular produto" logo após o botão "Gerar precificação Shopee" (após a linha 363, `</Button>`, antes do `{mode === "manual" && ...}`):

```tsx
<Button variant="secondary" onClick={() => setSimulatorOpen(true)}>
  Simular produto
</Button>
```

Adicione a renderização condicional do modal, logo antes do fechamento da `<section>` (após o bloco `{generationMessage && ...}`, antes de `</section>`):

```tsx
{simulatorOpen && (
  <ShopeeSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
)}
```

- [ ] **Step 4: Verificar que compila e rodar a suíte completa**

Run: `npx tsc --noEmit && npx vitest run`
Expected: `tsc` sem erros; suíte inteira passando

- [ ] **Step 5: Checagem manual no navegador**

Run: `npm run dev`, abrir um projeto com marketplace Shopee em `/precificacao`, clicar "Simular produto", preencher custo/margem/imposto/encargos (deixar "Tipo de vendedor" em "Usar config. do projeto"), clicar "Simular" e confirmar o resultado. Repetir escolhendo um tipo de vendedor explícito e confirmar que o resultado muda de acordo.

- [ ] **Step 6: Commit**

```bash
git add components/ShopeeSimulateProductModal.tsx components/ShopeePricingPanel.tsx
git commit -m "feat(pricing): modal de simulacao de produto de teste no painel Shopee"
```

---

## Task 8: Novidade pro usuário

**Files:**
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nenhuma (só dados estáticos).
- Produces: nova entrada no topo do array `PATCH_NOTES`, visível no painel "Novidades" de `/projects`.

- [ ] **Step 1: Ler o topo atual do arquivo pra confirmar o formato exato**

Run: `head -20 lib/patch-notes.ts` — confirme a estrutura de `{ date, title, description }` do item mais recente antes de adicionar o novo.

- [ ] **Step 2: Adicionar a entrada no topo do array**

Em `lib/patch-notes.ts`, adicione como primeiro item de `PATCH_NOTES` (mesma data do commit desta feature, ajustar se a data real do commit for diferente):

```ts
{
  date: "2026-08-06",
  title: "Simular produto antes de cadastrar",
  description: "Nos 3 marketplaces (Mercado Livre, TikTok Shop e Shopee), agora dá pra testar o preço de venda de um produto novo direto na tela de precificação — preenche custo, peso, dimensão e categoria (quando o marketplace usa) e vê o resultado na hora, sem precisar importar o produto de verdade."
},
```

- [ ] **Step 3: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 4: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs: novidade do simulador de produto de teste na precificacao"
```

---

## Task 9: Verificação final

**Files:** nenhum (task de verificação, sem mudança de código).

**Interfaces:** nenhuma.

- [ ] **Step 1: Rodar a suíte completa**

Run: `npx vitest run`
Expected: todos os arquivos passando, incluindo os 4 arquivos de teste novos desta feature (`ml-category-search-route`, `simulate-ml-price-route`, `simulate-tiktok-price-route`, `simulate-shopee-price-route`)

- [ ] **Step 2: Rodar o typecheck completo**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 3: Rodar o lint**

Run: `npm run lint`
Expected: sem erros

- [ ] **Step 4: Citar a contagem final no changelog (`HANDOFF.md`)**

Anote no `HANDOFF.md`, na entrada desta sessão: contagem de arquivos/testes da suíte completa e confirmação de `tsc --noEmit` limpo (convenção do repo, CLAUDE.md seção "Como rodar").
