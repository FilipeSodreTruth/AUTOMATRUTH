# Calculadora de Cupom ML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dado o preço/margem final que o produto deve ter DEPOIS de um cupom de desconto, calcular quanto de cupom (R$ e %) é necessário aplicar sobre o preço de tabela atual.

**Architecture:** Reaproveita 100% do motor de precificação ML já existente (`evaluateMlPriceScenario`/`calculateMlPricingScenario`). "Preço final pós-cupom" é tratado como um preço normal — a comissão/frete são calculados sobre ele exatamente como numa venda sem cupom (premissa de negócio confirmada pelo usuário, documentada na spec). Modo "preço alvo" é cálculo puro no client (`precoTabela - precoAlvo`); modo "margem alvo" precisa de uma cotação ML ao vivo, então usa uma rota nova que embrulha `calculateMlPricingScenario`.

**Tech Stack:** Next.js App Router (route handlers), React (client component), Prisma, Vitest.

## Global Constraints

- Sem persistência: a calculadora é simulação ao vivo, não grava em `PricingProductResult` nem afeta export.
- Sem testes de UI/componente novos; só um teste leve pra rota nova (poucos casos, não suíte exaustiva) — preferência explícita do usuário confirmada nesta sessão.
- Reaproveitar `evaluateMlPriceScenario`/`calculateMlPricingScenario` de `lib/ml-pricing-scenarios.ts` sem alterá-los.
- Ver spec completa em `docs/superpowers/specs/2026-07-30-cupom-ml-e-preco-manual-design.md` (seção "Feature 1").

---

### Task 1: Rota de cotação de cupom por margem alvo

**Files:**
- Create: `app/api/pricing/results/[id]/coupon/route.ts`
- Test: `tests/pricing-coupon-route.test.ts`

**Interfaces:**
- Consumes: `calculateMlPricingScenario` de `@/lib/ml-pricing-scenarios` (assinatura já existente: `MlSuggestedPriceInput` com `categoryId, listingTypeId, initialPrice, cost, taxPercent, extraPercent, extraFixedFee, buyerFreeShipping, dimensions, sellerReputation, desiredMarginPercent` → retorna `CalculatedMlPricingScenario`); `readMlPackageDimensions` de `@/lib/ml-package-dimensions`; `isConfirmedMlPricingCategory` de `@/lib/ml-pricing-category`; `parseUiSellerReputation` de `@/lib/ml-pricing-context`; `getSessionUser`/`isAdmin` de `@/lib/session`; `canAccessProject` de `@/lib/project-context`; `prisma` de `@/lib/prisma`; `fromJsonString` de `@/lib/json`.
- Produces: `POST /api/pricing/results/[id]/coupon` aceita `{ desiredMarginPercent: number, buyerFreeShipping?: boolean, listingTypeId?: "gold_special"|"gold_pro", allowUnconfirmedCategory?: boolean }` e responde `{ ok: true, scenario: CalculatedMlPricingScenario }` (ou `{ ok: false, error: string }` com status 400/401/404/422). Usado pelo Task 3.

- [ ] **Step 1: Escrever a rota**

Espelha as checagens de auth/acesso/categoria/custo já usadas em `app/api/pricing/results/[id]/simulate/route.ts`, trocando a chamada final para resolver o preço a partir de uma margem alvo (em vez de avaliar um preço fixo):

```ts
// app/api/pricing/results/[id]/coupon/route.ts
import { NextResponse } from "next/server";
import { calculateMlPricingScenario } from "@/lib/ml-pricing-scenarios";
import { fromJsonString } from "@/lib/json";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { parseUiSellerReputation } from "@/lib/ml-pricing-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null) as {
    desiredMarginPercent?: unknown;
    buyerFreeShipping?: unknown;
    listingTypeId?: unknown;
    allowUnconfirmedCategory?: unknown;
  } | null;

  const desiredMarginPercent = Number(body?.desiredMarginPercent);
  if (!Number.isFinite(desiredMarginPercent)) {
    return NextResponse.json({ ok: false, error: "Margem alvo inválida." }, { status: 400 });
  }

  const result = await prisma.pricingProductResult.findUnique({
    include: { pricingRun: { include: { project: true } }, productReview: true },
    where: { id }
  });
  const canSimulate = result && (result.pricingRun.project
    ? canAccessProject(user, result.pricingRun.project)
    : isAdmin(user) || result.pricingRun.userId === user.id);
  if (!result || !canSimulate) {
    return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  }
  if (!result.categoryId || result.cost == null) {
    return NextResponse.json({ ok: false, error: "Produto sem categoria ou custo." }, { status: 422 });
  }

  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  if (!approvalEligible && body?.allowUnconfirmedCategory !== true) {
    return NextResponse.json(
      { ok: false, error: "Confirme a categoria do Mercado Livre antes de calcular o cupom." },
      { status: 422 }
    );
  }

  const raw = fromJsonString<Record<string, unknown>>(
    result.productReview?.rawSpreadsheetData || result.rawInput,
    {}
  );
  const listingTypeId = body?.listingTypeId === "gold_special" ? "gold_special" : "gold_pro";
  const buyerFreeShipping = Boolean(body?.buyerFreeShipping);
  const initialPrice = result.suggestedPrice ?? result.currentPrice ?? Math.max(result.cost * 2, 10);

  const scenario = await calculateMlPricingScenario({
    categoryId: result.categoryId,
    listingTypeId,
    initialPrice,
    cost: result.cost,
    taxPercent: result.taxPercent || 0,
    extraPercent: result.extraPercent || 0,
    extraFixedFee: result.extraFixedFee || 0,
    buyerFreeShipping,
    dimensions: readMlPackageDimensions(raw),
    sellerReputation: parseUiSellerReputation(result.pricingRun.sellerReputation),
    desiredMarginPercent
  });

  return NextResponse.json({ ok: true, approvalEligible, scenario });
}
```

- [ ] **Step 2: Escrever um teste leve (feliz + um erro), sem suíte exaustiva**

```ts
// tests/pricing-coupon-route.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn() }));

const { pricingResultFindUnique } = vi.hoisted(() => ({
  pricingResultFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { pricingProductResult: { findUnique: pricingResultFindUnique } }
}));

const { calculateMlPricingScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario }));

import { POST } from "@/app/api/pricing/results/[id]/coupon/route";
import { canAccessProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1" };
const savedResult = {
  id: "result1",
  categoryId: "MLB123",
  categoryStatus: "confirmed_listing",
  cost: 50,
  suggestedPrice: 100,
  currentPrice: 90,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawInput: "{}",
  productReview: { rawSpreadsheetData: JSON.stringify({ Altura: 10, Largura: 20, Profundidade: 30, PesoBruto: 0.5 }) },
  pricingRun: { sellerReputation: "amarelo", userId: "u1", project }
};

function request(body: unknown = { desiredMarginPercent: 20 }) {
  return new Request("http://localhost/api/pricing/results/result1/coupon", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isAdmin).mockReset();
  vi.mocked(canAccessProject).mockReset();
  pricingResultFindUnique.mockReset();
  calculateMlPricingScenario.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isAdmin).mockReturnValue(false);
  vi.mocked(canAccessProject).mockReturnValue(true);
  pricingResultFindUnique.mockResolvedValue(savedResult);
  calculateMlPricingScenario.mockResolvedValue({
    suggestedPrice: 85,
    netMarginPercent: 20,
    quoteConfidence: "official"
  });
});

describe("POST /api/pricing/results/[id]/coupon", () => {
  it("resolve o preco final a partir da margem alvo", async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: "result1" }) });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(data.scenario.suggestedPrice).toBe(85);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ desiredMarginPercent: 20, initialPrice: 100 })
    );
  });

  it("rejeita margem alvo invalida", async () => {
    const response = await POST(
      request({ desiredMarginPercent: "abc" }),
      { params: Promise.resolve({ id: "result1" }) }
    );
    expect(response.status).toBe(400);
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Rodar os testes**

Run: `npx vitest run tests/pricing-coupon-route.test.ts`
Expected: PASS (2 testes)

- [ ] **Step 4: Commit**

```bash
git add app/api/pricing/results/\[id\]/coupon/route.ts tests/pricing-coupon-route.test.ts
git commit -m "feat(pricing): rota de cotacao de cupom ML por margem alvo"
```

---

### Task 2: Componente `MlCouponCalculator` + integração na tabela de decisão

**Files:**
- Create: `components/MlCouponCalculator.tsx`
- Modify: `components/PricingDecisionTable.tsx:774-795` (função `DecisionDetails`)

**Interfaces:**
- Consumes: `PricingDecisionResult` (tipo já exportado em `components/PricingDecisionTable.tsx:19`, usa os campos `id`, `suggestedPrice`, `buyerFreeShipping`, `listingTypeId` já presentes); `Input` de `@/components/ui`; `money`, `parseBrazilianNumber` de `@/lib/utils`; a rota do Task 1 (`POST /api/pricing/results/[id]/coupon`).
- Produces: `export function MlCouponCalculator({ result }: { result: PricingDecisionResult })`, renderizado dentro de `DecisionDetails`.

- [ ] **Step 1: Criar o componente**

```tsx
// components/MlCouponCalculator.tsx
"use client";

import { useState } from "react";
import { Input } from "@/components/ui";
import { money, parseBrazilianNumber } from "@/lib/utils";
import type { PricingDecisionResult } from "@/components/PricingDecisionTable";

type CouponMode = "price" | "margin";

export function MlCouponCalculator({ result }: { result: PricingDecisionResult }) {
  const [mode, setMode] = useState<CouponMode>("price");
  const [targetInput, setTargetInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [marginFinalPrice, setMarginFinalPrice] = useState<number | null>(null);

  const precoTabela = result.suggestedPrice;

  function switchMode(next: CouponMode) {
    setMode(next);
    setTargetInput("");
    setError("");
    setMarginFinalPrice(null);
  }

  async function resolveFromMargin() {
    const desiredMarginPercent = parseBrazilianNumber(targetInput);
    if (desiredMarginPercent == null) {
      setError("Informe uma margem alvo válida.");
      return;
    }
    setLoading(true);
    setError("");
    setMarginFinalPrice(null);
    try {
      const response = await fetch(`/api/pricing/results/${result.id}/coupon`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          desiredMarginPercent,
          buyerFreeShipping: result.buyerFreeShipping,
          listingTypeId: result.listingTypeId
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || data.scenario?.suggestedPrice == null) {
        throw new Error(
          data.error || data.scenario?.missingContext || "Não foi possível calcular o cupom para essa margem."
        );
      }
      setMarginFinalPrice(data.scenario.suggestedPrice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível calcular o cupom para essa margem.");
    } finally {
      setLoading(false);
    }
  }

  if (precoTabela == null) {
    return (
      <div className="mb-5 border p-4 text-sm" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
        Gere um preço para este produto antes de calcular o cupom.
      </div>
    );
  }

  const targetNumber = parseBrazilianNumber(targetInput);
  const finalPrice = mode === "price" ? targetNumber : marginFinalPrice;
  const cupomReais = finalPrice != null ? precoTabela - finalPrice : null;
  const cupomPercent = cupomReais != null ? (cupomReais / precoTabela) * 100 : null;

  return (
    <div className="mb-5 border p-4" style={{ borderColor: "var(--line)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold" style={{ color: "var(--ink)" }}>Calculadora de cupom</p>
        <div className="flex h-9 rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
          <button
            type="button"
            onClick={() => switchMode("price")}
            className="rounded px-3 text-sm font-semibold"
            style={{
              background: mode === "price" ? "var(--ink)" : "transparent",
              color: mode === "price" ? "var(--panel)" : "var(--muted)"
            }}
          >
            Preço alvo
          </button>
          <button
            type="button"
            onClick={() => switchMode("margin")}
            className="rounded px-3 text-sm font-semibold"
            style={{
              background: mode === "margin" ? "var(--ink)" : "transparent",
              color: mode === "margin" ? "var(--panel)" : "var(--muted)"
            }}
          >
            Margem alvo
          </button>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          {mode === "price" ? "Preço final desejado (pós-cupom)" : "Margem final desejada % (pós-cupom)"}
          <Input
            aria-label={mode === "price" ? "Preço final desejado" : "Margem final desejada"}
            className="mt-1 h-9 w-full tabular-nums"
            inputMode="decimal"
            value={targetInput}
            onChange={(event) => {
              setTargetInput(event.target.value);
              setError("");
              if (mode === "margin") setMarginFinalPrice(null);
            }}
            onBlur={mode === "margin" ? () => void resolveFromMargin() : undefined}
          />
        </label>
        <div className="text-xs" style={{ color: "var(--muted)" }}>
          Preço de tabela atual: {" "}
          <span className="font-medium tabular-nums" style={{ color: "var(--ink)" }}>{money(precoTabela)}</span>
        </div>
      </div>
      {loading && <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Calculando...</p>}
      {error && <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>{error}</p>}
      {!loading && !error && cupomReais != null && (
        cupomReais > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Cupom necessário (R$)</p>
              <p className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(cupomReais)}</p>
            </div>
            <div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Cupom necessário (%)</p>
              <p className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{cupomPercent?.toFixed(2)}%</p>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
            O alvo informado já está acima do preço de tabela atual — não é preciso dar cupom.
          </p>
        )
      )}
    </div>
  );
}
```

- [ ] **Step 2: Integrar no `DecisionDetails`**

Em `components/PricingDecisionTable.tsx`, adicionar o import no topo (perto da linha 11):

```ts
import { MlCouponCalculator } from "@/components/MlCouponCalculator";
```

E trocar o corpo de `DecisionDetails` (linhas 784) de:

```tsx
      {result.error ? <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p> : <ProductSimulator result={result} onApprovalCandidate={onSimulationApproval} />}
```

para:

```tsx
      {result.error ? (
        <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p>
      ) : (
        <>
          <ProductSimulator result={result} onApprovalCandidate={onSimulationApproval} />
          <MlCouponCalculator result={result} />
        </>
      )}
```

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros novos.

- [ ] **Step 4: Verificação manual**

Rodar `npm run dev`, abrir `/precificacao` num projeto com uma rodada ML já gerada, expandir um produto e confirmar: (a) modo "Preço alvo" calcula o cupom instantaneamente sem chamada de rede; (b) modo "Margem alvo" chama a rota nova e mostra o cupom após sair do campo; (c) produto sem `suggestedPrice` mostra o aviso de "gere um preço antes".

- [ ] **Step 5: Commit**

```bash
git add components/MlCouponCalculator.tsx components/PricingDecisionTable.tsx
git commit -m "feat(pricing): calculadora de cupom ML por produto na tabela de decisao"
```

## Self-Review Notes

- Cobertura da spec (Feature 1): premissa de cálculo (comissão sobre preço pós-cupom) → Task 1; toggle preço/margem alvo por produto → Task 2; sem persistência → nenhuma migration/gravação em nenhum task; testes mínimos → só Task 1 tem teste, Task 2 é verificação manual, conforme decidido na spec.
- Tipos consistentes: `MlCouponCalculator` usa exatamente os campos de `PricingDecisionResult` já existentes (`id`, `suggestedPrice`, `buyerFreeShipping`, `listingTypeId`), sem inventar campo novo no tipo.
