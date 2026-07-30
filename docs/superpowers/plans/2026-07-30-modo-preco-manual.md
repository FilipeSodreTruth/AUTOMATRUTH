# Modo de Geração "Por Preço Manual" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar um segundo modo de geração em lote nos três marketplaces (ML, TikTok Shop, Shopee): em vez de resolver o preço a partir de uma margem desejada, o usuário digita o preço de venda de cada produto e o sistema calcula taxas/frete/margem resultante para esse preço.

**Architecture:** Cada marketplace já tem uma função pura "avaliar dado um preço fixo" (`evaluateMlPriceScenario`/`evaluateMlPriceScenarios`, `evaluateTikTokPrice`, `evaluateShopeePrice`) — todas já usadas hoje no fluxo de revalidação de aprovação. O modo manual troca, dentro das rotas `generate-*-prices` já existentes, a chamada que RESOLVE o preço a partir da margem (`calculateMlPricingScenario`/`findMinimumTikTokPrice`/`findMinimumShopeePrice`) pela chamada que AVALIA o preço informado, sem nenhum motor de cálculo novo. No client, cada painel "Regras desta rodada" ganha um toggle e, no modo manual, uma grade de preço por produto pré-populada com o preço atualmente sugerido/anunciado (carregado uma vez em `app/precificacao/page.tsx`, a mesma página que já monta o painel).

**Tech Stack:** Next.js App Router (route handlers + server component), React (client components), Prisma, Vitest.

## Global Constraints

- Sem migration: `mode`/preço manual são parâmetros de execução da rodada, não persistidos no schema. `desiredMarginPercent` do resultado fica `null` no modo manual (já é um valor válido hoje).
- Testes mínimos: um teste de integração por rota (`generate-ml-prices`, `generate-tiktok-prices`, `generate-shopee-prices`) cobrindo só a escolha de modo — sem suíte nova de cálculo, sem teste de componente. Preferência explícita do usuário confirmada nesta sessão.
- Produto sem preço manual informado grava `status: "error"` com mensagem clara — nunca quebra a rodada inteira.
- Ver spec completa em `docs/superpowers/specs/2026-07-30-cupom-ml-e-preco-manual-design.md` (seção "Feature 2").

---

### Task 1: Helpers compartilhados (custo do produto e parsing de preços manuais)

**Files:**
- Create: `lib/product-cost.ts`
- Create: `lib/manual-pricing.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts:19-23`
- Modify: `app/api/projects/[id]/generate-tiktok-prices/route.ts:56-67`
- Modify: `app/api/projects/[id]/generate-shopee-prices/route.ts` (função `readCost`, mesmo corpo das outras duas)

**Interfaces:**
- Consumes: `parseBrazilianNumber` de `@/lib/utils`.
- Produces: `readProductCost(raw: Record<string, unknown>): number | null` (mesmo comportamento das três funções `readCost` hoje duplicadas); `parseManualPrices(value: unknown): Map<string, number>` (usado pelos Tasks 3-5 para ler `manualPrices` do corpo da requisição).

- [ ] **Step 1: Criar `lib/product-cost.ts` com a lógica hoje triplicada**

```ts
// lib/product-cost.ts
import { parseBrazilianNumber } from "@/lib/utils";

export function readProductCost(raw: Record<string, unknown>): number | null {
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
```

- [ ] **Step 2: Criar `lib/manual-pricing.ts`**

```ts
// lib/manual-pricing.ts
export function parseManualPrices(value: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!value || typeof value !== "object") return map;
  for (const [productId, price] of Object.entries(value as Record<string, unknown>)) {
    const parsed = Number(price);
    if (Number.isFinite(parsed) && parsed > 0) map.set(productId, parsed);
  }
  return map;
}
```

- [ ] **Step 3: Trocar a função local pela importada nas três rotas**

Em `app/api/projects/[id]/generate-ml-prices/route.ts`, remover a função `readCost` (linhas 19-23) e adicionar no topo do arquivo:

```ts
import { readProductCost } from "@/lib/product-cost";
```

Trocar a única chamada `readCost(raw)` (linha 168) por `readProductCost(raw)`.

Repetir exatamente o mesmo em `app/api/projects/[id]/generate-tiktok-prices/route.ts` (remove `readCost` linhas 56-67, importa `readProductCost`, troca as duas chamadas `readCost(raw)` por `readProductCost(raw)`) e em `app/api/projects/[id]/generate-shopee-prices/route.ts` (mesmo padrão).

- [ ] **Step 4: Rodar as suítes das três rotas pra confirmar que o refactor não quebrou nada**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-tiktok-prices-route.test.ts tests/generate-shopee-prices-route.test.ts`
Expected: PASS (comportamento idêntico, só a origem da função mudou)

- [ ] **Step 5: Commit**

```bash
git add lib/product-cost.ts lib/manual-pricing.ts app/api/projects/\[id\]/generate-ml-prices/route.ts app/api/projects/\[id\]/generate-tiktok-prices/route.ts app/api/projects/\[id\]/generate-shopee-prices/route.ts
git commit -m "refactor(pricing): extrai helpers compartilhados de custo e preco manual"
```

---

### Task 2: Matriz de avaliação ML por preço fixo

**Files:**
- Modify: `lib/ml-pricing-result-matrix.ts`

**Interfaces:**
- Consumes: `evaluateMlPriceScenario` de `@/lib/ml-pricing-scenarios` (já existe, dado um preço fixo); `CalculatedMlPricingScenario`, `pinnedShippingKey`.
- Produces: `evaluateMlPricingMatrix(input: MlPricingEvaluationMatrixInput): Promise<{ scenarios: CalculatedMlPricingScenario[]; selected: CalculatedMlPricingScenario | null }>` — usado pelo Task 3 no modo manual do ML, espelhando `quoteMlPricingMatrix` mas avaliando um preço fixo em vez de convergir a partir de uma margem.

- [ ] **Step 1: Extrair a lógica de seleção de cenário compartilhada**

Em `lib/ml-pricing-result-matrix.ts`, adicionar o import de `evaluateMlPriceScenario` (linha 6-9 já importa `calculateMlPricingScenario`):

```ts
import {
  calculateMlPricingScenario,
  evaluateMlPriceScenario,
  type CalculatedMlPricingScenario
} from "@/lib/ml-pricing-scenarios";
```

Adicionar, antes de `quoteMlPricingMatrix` (antes da linha 65), a função extraída:

```ts
function selectPreferredScenario(
  scenarios: CalculatedMlPricingScenario[],
  selectedListingTypeId: "gold_special" | "gold_pro",
  selectedBuyerFreeShipping: boolean
): CalculatedMlPricingScenario | null {
  // O ML pode exigir frete gratis mesmo quando o usuario preferiu "pago pelo
  // comprador" (preco/categoria empurram pra cima do limiar). Nesse caso o
  // cenario "pago" fica indisponivel (evaluateQuote rejeita), entao caimos
  // pro cenario gratis do mesmo tipo de anuncio.
  const preferred = scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      scenario.buyerFreeShipping === selectedBuyerFreeShipping
  );
  const effectiveFreeShipping =
    selectedBuyerFreeShipping || Boolean(preferred?.mandatoryFreeShipping);
  return scenarios.find(
    (scenario) =>
      scenario.listingTypeId === selectedListingTypeId &&
      scenario.buyerFreeShipping === effectiveFreeShipping
  ) ?? null;
}
```

Trocar o corpo de `quoteMlPricingMatrix` (linhas 65-106) para usar a função extraída:

```ts
export async function quoteMlPricingMatrix(
  input: MlPricingMatrixInput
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
      calculateMlPricingScenario({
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

- [ ] **Step 2: Adicionar a variante por preço fixo**

Logo depois de `quoteMlPricingMatrix`, adicionar:

```ts
export type MlPricingEvaluationMatrixInput = {
  categoryId: string;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  selectedListingTypeId: "gold_special" | "gold_pro";
  selectedBuyerFreeShipping: boolean;
  recentShippingQuotes?: Map<string, CachedShippingQuote>;
};

export async function evaluateMlPricingMatrix(
  input: MlPricingEvaluationMatrixInput
): Promise<{
  scenarios: CalculatedMlPricingScenario[];
  selected: CalculatedMlPricingScenario | null;
}> {
  const {
    selectedListingTypeId,
    selectedBuyerFreeShipping,
    recentShippingQuotes,
    price,
    ...scenarioInput
  } = input;
  const scenarios = await Promise.all(
    COMBINATIONS.map((combination) =>
      evaluateMlPriceScenario({
        ...scenarioInput,
        price,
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

- [ ] **Step 3: Checar tipos e rodar a suíte de precificação ML existente**

Run: `npx tsc --noEmit && npx vitest run tests/generate-ml-prices-route.test.ts tests/ml-pricing-scenarios.test.ts`
Expected: PASS, sem erros de tipo (nenhum comportamento existente muda — só extração + função nova ainda não usada em nenhum lugar).

- [ ] **Step 4: Commit**

```bash
git add lib/ml-pricing-result-matrix.ts
git commit -m "feat(pricing): matriz de avaliacao ML por preco fixo (modo manual)"
```

---

### Task 3: Modo manual no Mercado Livre (dados, grade, painel, rota)

**Files:**
- Create: `components/ManualPriceGrid.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `components/MlPricingPanel.tsx`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Test: `tests/generate-ml-prices-route.test.ts` (adicionar um caso)

**Interfaces:**
- Consumes: `readProductCost` (Task 1), `evaluateMlPricingMatrix` (Task 2), `parseManualPrices` (Task 1), `Input` de `@/components/ui`, `money`/`parseBrazilianNumber` de `@/lib/utils`.
- Produces: `export type ManualPriceGridProduct = { id: string; sku: string | null; name: string; cost: number | null; defaultPrice: number | null }` e `export function ManualPriceGrid(...)`, reaproveitados pelos Tasks 4 e 5. `POST /api/projects/[id]/generate-ml-prices` passa a aceitar `{ mode?: "margin" | "manual", manualPrices?: Record<string, number> }` além do payload já existente.

- [ ] **Step 1: Criar a grade compartilhada de preço manual**

```tsx
// components/ManualPriceGrid.tsx
"use client";

import { Input } from "@/components/ui";
import { money } from "@/lib/utils";

export type ManualPriceGridProduct = {
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
};

export function ManualPriceGrid({
  products,
  prices,
  onChange
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  onChange: (productId: string, value: string) => void;
}) {
  return (
    <div
      className="mt-4 max-h-80 overflow-y-auto rounded-card border"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
    >
      <table className="w-full text-left text-sm">
        <thead style={{ background: "var(--panel-inset)" }}>
          <tr>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Produto / SKU</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Custo</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Preço manual</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr key={product.id} className="border-t" style={{ borderColor: "var(--line)" }}>
              <td className="px-3 py-2">
                <p className="font-medium" style={{ color: "var(--ink)" }}>{product.name}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>{product.sku || "Sem SKU"}</p>
              </td>
              <td className="px-3 py-2 tabular-nums">
                {product.cost != null ? money(product.cost) : "—"}
              </td>
              <td className="px-3 py-2">
                <Input
                  aria-label={`Preço manual de ${product.name}`}
                  className="h-9 w-32 tabular-nums"
                  inputMode="decimal"
                  value={
                    prices[product.id] ??
                    (product.defaultPrice != null ? String(product.defaultPrice) : "")
                  }
                  onChange={(event) => onChange(product.id, event.target.value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Carregar a lista de produtos com preço padrão em `app/precificacao/page.tsx`**

Adicionar o import no topo:

```ts
import { readProductCost } from "@/lib/product-cost";
import { fromJsonString } from "@/lib/json";
```

Logo depois do bloco que calcula `variationCountByParentSku` (por volta da linha 158, antes de `const results = latestRun?.results ?? [];`), adicionar:

```ts
const pricingProducts = currentProject
  ? await prisma.productReview.findMany({
      where: {
        projectId: currentProject.id,
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ],
        status: { not: "prohibited" }
      },
      orderBy: [{ originalName: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        sku: true,
        originalName: true,
        price: true,
        rawSpreadsheetData: true
      }
    })
  : [];
```

E, logo depois de `const results = latestRun?.results ?? [];` (linha 160), adicionar:

```ts
const suggestedPriceByProductReviewId = new Map(
  results
    .filter((result) => result.productReviewId)
    .map((result) => [result.productReviewId as string, result.suggestedPrice])
);
const manualPricingProducts = pricingProducts.map((product) => ({
  id: product.id,
  sku: product.sku,
  name: product.originalName,
  cost: readProductCost(fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {})),
  defaultPrice: suggestedPriceByProductReviewId.get(product.id) ?? product.price ?? null
}));
```

E trocar a chamada do painel ML (linha 222) de:

```tsx
<MlPricingPanel projectId={currentProject.id} defaults={mlRoundDefaults} />
```

para:

```tsx
<MlPricingPanel
  projectId={currentProject.id}
  defaults={mlRoundDefaults}
  manualPricingProducts={manualPricingProducts}
/>
```

- [ ] **Step 3: Adicionar o toggle e a grade no `MlPricingPanel`**

Reescrever `components/MlPricingPanel.tsx` por completo:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { parseBrazilianNumber } from "@/lib/utils";

export type MlPricingPanelDefaults = {
  marginPercent?: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  reputation?: string | null;
  buyerFreeShipping?: boolean | null;
};

function formatDefault(value: number | null | undefined, fallback: string) {
  return value != null && Number.isFinite(value) ? String(value) : fallback;
}

export function MlPricingPanel({
  projectId,
  defaults,
  manualPricingProducts
}: {
  projectId: string;
  defaults?: MlPricingPanelDefaults;
  manualPricingProducts: ManualPriceGridProduct[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState(
    () => formatDefault(defaults?.marginPercent, "20")
  );
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState(
    () => formatDefault(defaults?.taxPercent, "0")
  );
  const [extraPercent, setExtraPercent] = useState(
    () => formatDefault(defaults?.extraPercent, "0")
  );
  const [extraFixedFee, setExtraFixedFee] = useState(
    () => formatDefault(defaults?.extraFixedFee, "0")
  );
  const [reputation, setReputation] = useState(defaults?.reputation || "verde");
  const [shippingType, setShippingType] = useState(
    defaults?.buyerFreeShipping ? "gratis" : "pago"
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function pollRun(runId: string) {
    try {
      const response = await fetch(`/api/pricing/runs?id=${runId}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) return;
      setProgress({ processed: data.processedRows, total: data.totalRows });
      if (data.status === "processing") return;
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      setMessage(
        `Preços gerados: ${data.okRows}. Sem custo (pulados): ${data.skippedRows}. Falhas: ${data.errorRows}.`
      );
      setProgress(null);
      setLoading(false);
      router.refresh();
    } catch {
      /* silencioso - e um poll, tenta de novo no proximo tick */
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") continue;
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setMessage(`Preço manual inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    return payload;
  }

  async function generate() {
    const body: Record<string, unknown> = {
      taxPercent: inputNumber(taxPercent),
      extraPercent: inputNumber(extraPercent),
      extraFixedFee: inputNumber(extraFixedFee),
      reputation,
      buyerFreeShipping: shippingType === "gratis"
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload();
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = inputNumber(marginPercent);
    }

    setLoading(true);
    setProgress(null);
    setMessage("Gerando preços com comissão e custo de envio cotados na API oficial do Mercado Livre...");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-ml-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar precos.");
      setProgress({ processed: 0, total: data.total });
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => pollRun(data.runId), 2000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao gerar precos.");
      setLoading(false);
    }
  }

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique margem, imposto e custos oficiais do Mercado Livre.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button
          type="button"
          onClick={() => setMode("margin")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}
        >
          Por margem
        </button>
        <button
          type="button"
          onClick={() => setMode("manual")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}
        >
          Por preço manual
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Margem %
            <Input className="mt-1 h-9 w-24 tabular-nums" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} inputMode="decimal" />
          </label>
        )}
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Imposto %
          <Input className="mt-1 h-9 w-24 tabular-nums" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra %
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra R$
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Reputação
          <Select className="mt-1 h-9 w-44" value={reputation} onChange={(e) => setReputation(e.target.value)}>
            <option value="verde">Verde / Sem reputacao</option>
            <option value="amarelo">Amarela</option>
            <option value="laranja_vermelho">Laranja / Vermelha</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de envio
          <Select className="mt-1 h-9 w-48" value={shippingType} onChange={(e) => setShippingType(e.target.value)}>
            <option value="pago">Pago pelo comprador</option>
            <option value="gratis">Frete grátis</option>
          </Select>
        </label>
        <Button onClick={generate} disabled={loading}>
          <SlidersHorizontal size={16} /> {loading ? "Gerando..." : "Gerar precificação"}
        </Button>
        <a
          className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          href={`/api/projects/${projectId}/price-sheet`}
        >
          <Download size={16} /> Baixar planilha com Preço ML
        </a>
      </div>
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
      )}
      {progress && (
        <div className="mt-3" role="status">
          <p className="text-sm font-medium tabular-nums" style={{ color: "var(--ink)" }}>
            {progress.processed} de {progress.total} produtos processados
          </p>
          <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-full rounded-full transition-[width]"
              style={{
                width: `${progress.total ? Math.min(100, (progress.processed / progress.total) * 100) : 0}%`,
                background: "var(--neon)"
              }}
            />
          </div>
        </div>
      )}
      {message && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{message}</p>}
    </section>
  );
}

function inputNumber(value: string) {
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}
```

- [ ] **Step 4: Modo manual na rota `generate-ml-prices`**

No topo de `app/api/projects/[id]/generate-ml-prices/route.ts`, adicionar aos imports:

```ts
import { evaluateMlPricingMatrix, quoteMlPricingMatrix, toMlPricingScenarioPersistence } from "@/lib/ml-pricing-result-matrix";
import { parseManualPrices } from "@/lib/manual-pricing";
```

(troca a linha de import existente de `ml-pricing-result-matrix` para incluir `evaluateMlPricingMatrix`).

Na função `POST`, onde hoje lê o config (linhas 48-54), trocar por:

```ts
const config = await request.json().catch(() => ({}));
const mode: "margin" | "manual" = config.mode === "manual" ? "manual" : "margin";
const manualPrices = mode === "manual" ? parseManualPrices(config.manualPrices) : new Map<string, number>();
const marginPercent = Number(config.marginPercent) || 20;
const taxPercent = Number(config.taxPercent) || 0;
const extraPercent = Number(config.extraPercent) || 0;
const extraFixedFee = Number(config.extraFixedFee) || 0;
const sellerReputation = parseUiSellerReputation(config.reputation);
const buyerFreeShippingDefault = Boolean(config.buyerFreeShipping);
```

Na chamada de `processRun(...)` (linhas 104-111), adicionar `mode` e `manualPrices` ao objeto de config passado:

```ts
processRun(run.id, products, {
  buyerFreeShippingDefault,
  mode,
  manualPrices,
  marginPercent,
  taxPercent,
  extraPercent,
  extraFixedFee,
  sellerReputation,
  defaultWeightG: config.defaultWeightG
}).catch(async (error) => {
```

Na assinatura de `processRun` (linhas 126-148), adicionar os dois campos novos ao tipo do parâmetro `config`:

```ts
config: {
  buyerFreeShippingDefault: boolean;
  mode: "margin" | "manual";
  manualPrices: Map<string, number>;
  marginPercent: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  sellerReputation: ReturnType<typeof parseUiSellerReputation>;
  defaultWeightG: unknown;
}
```

E na desestruturação logo abaixo (linhas 149-156), incluir `mode, manualPrices`:

```ts
const {
  buyerFreeShippingDefault,
  mode,
  manualPrices,
  marginPercent,
  taxPercent,
  extraPercent,
  extraFixedFee,
  sellerReputation
} = config;
```

Dentro do `slice.map(async (product) => {...})`, logo depois do bloco que grava o erro de "sem custo válido" (depois do `return;` da linha ~186), adicionar a checagem de preço manual ausente:

```ts
const manualPrice = mode === "manual" ? manualPrices.get(product.id) : undefined;
if (mode === "manual" && (manualPrice == null || manualPrice <= 0)) {
  skipped++;
  await prisma.pricingProductResult.create({
    data: {
      pricingRunId: runId,
      productReviewId: product.id,
      sku: product.sku,
      productName: product.originalName,
      cost,
      currentPrice: product.price,
      error: "Preço manual não informado para este produto.",
      status: "error"
    }
  });
  return;
}
```

Trocar a chamada de `quoteMlPricingMatrix` (linhas 249-262) por uma escolha entre os dois motores:

```ts
const matrix = mode === "manual"
  ? await evaluateMlPricingMatrix({
      categoryId: result.categoryId ?? "",
      price: manualPrice!,
      cost,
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
      categoryId: result.categoryId ?? "",
      initialPrice: result.currentPrice ?? result.suggestedPrice ?? Math.max(cost * 2, 10),
      cost,
      desiredMarginPercent: marginPercent,
      taxPercent,
      extraPercent,
      extraFixedFee,
      dimensions,
      sellerReputation,
      selectedListingTypeId,
      selectedBuyerFreeShipping,
      recentShippingQuotes
    });
```

Na construção de `persistedResult` (linhas 267-291), adicionar `desiredMarginPercent` explícito nos dois ramos e trocar a mensagem de erro padrão:

```ts
const selectedScenario = matrix.selected;
const persistedResult = selectedScenario?.suggestedPrice != null ? {
  ...result,
  desiredMarginPercent: mode === "manual" ? null : result.desiredMarginPercent,
  suggestedPrice: selectedScenario.suggestedPrice,
  marketplaceFeePercent: selectedScenario.percentageFee,
  marketplaceFeeAmount: selectedScenario.saleFeeAmount,
  fixedFeeAmount: selectedScenario.fixedFeeAmount,
  shippingCostAmount: selectedScenario.shippingCostAmount,
  buyerFreeShipping: selectedScenario.buyerFreeShipping,
  listingTypeId: selectedScenario.listingTypeId,
  rawMarketplaceFee: selectedScenario.quoteMetadata,
  error: null,
  status: "ok" as const
} : {
  ...result,
  desiredMarginPercent: mode === "manual" ? null : result.desiredMarginPercent,
  suggestedPrice: null,
  marketplaceFeePercent: null,
  marketplaceFeeAmount: null,
  fixedFeeAmount: null,
  shippingCostAmount: null,
  buyerFreeShipping: selectedScenario?.buyerFreeShipping ?? false,
  listingTypeId: selectedScenario?.listingTypeId ?? selectedListingTypeId,
  rawMarketplaceFee: selectedScenario?.quoteMetadata ?? result.rawMarketplaceFee,
  error: selectedScenario?.missingContext || (mode === "manual"
    ? "Cotação ML incompleta para o preço informado."
    : "Cotação ML incompleta: não foi possível garantir a margem alvo."),
  status: "error" as const
};
```

- [ ] **Step 5: Adicionar um teste leve de modo manual**

`tests/generate-ml-prices-route.test.ts` já mocka `@/lib/ml-pricing-scenarios`, mas só exporta `calculateMlPricingScenario` (linhas 39-40) — a nova `evaluateMlPricingMatrix` (Task 2) chama `evaluateMlPriceScenario`, do mesmo módulo, que também precisa ser mockado, senão o teste falha com "evaluateMlPriceScenario is not a function". Trocar essas duas linhas por:

```ts
const { calculateMlPricingScenario, evaluateMlPriceScenario } = vi.hoisted(() => ({
  calculateMlPricingScenario: vi.fn(),
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario, evaluateMlPriceScenario }));
```

No `beforeEach` (logo depois do bloco `calculateMlPricingScenario.mockReset(); calculateMlPricingScenario.mockImplementation(...)`, por volta da linha 158), adicionar o reset/implementação do novo mock, devolvendo o preço avaliado como o próprio preço de entrada (é isso que `evaluateMlPriceScenario` faz de verdade — avalia o preço dado, não resolve um novo):

```ts
evaluateMlPriceScenario.mockReset();
evaluateMlPriceScenario.mockImplementation(async (input: {
  price: number;
  listingTypeId: "gold_special" | "gold_pro";
  buyerFreeShipping: boolean;
}) => ({
  listingTypeId: input.listingTypeId,
  suggestedPrice: input.price,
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
  netReceivable: input.price - 20 - 7,
  netProfit: input.price - 20 - 7 - 50,
  netMarginPercent: 15
}));
```

Dentro do `describe("POST /api/projects/[id]/generate-ml-prices", ...)` existente, adicionar (reaproveitando as fixtures já declaradas no arquivo: `usuario`, `projeto`, `produto`, `resultadoOk`, `req`, `waitForRunCompletion`):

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

it("modo manual sem preco informado grava erro claro, sem chamar o motor de precificacao", async () => {
  vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
  findUnique.mockResolvedValue(projeto);
  findMany.mockResolvedValue([produto]);
  pricingRunCreate.mockResolvedValue({ id: "run1" });
  pricingProductResultCreate.mockResolvedValue({ id: "res1" });
  pricingRunUpdate.mockResolvedValue({});

  const res = await POST(
    req({ mode: "manual", manualPrices: {}, taxPercent: 0 }),
    { params: Promise.resolve({ id: "proj1" }) }
  );
  expect(res.status).toBe(200);
  await waitForRunCompletion();

  expect(calculatePricingForRow).not.toHaveBeenCalled();
  expect(pricingProductResultCreate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({
      productReviewId: "pr1",
      error: "Preço manual não informado para este produto.",
      status: "error"
    })
  }));
});
```

`produto.id` é `"pr1"` (fixture já declarada no arquivo, linha ~65) — por isso a chave usada em `manualPrices` é `pr1`, não um SKU.

- [ ] **Step 6: Rodar os testes e checar tipos**

Run: `npx tsc --noEmit && npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: PASS

- [ ] **Step 7: Verificação manual**

Rodar `npm run dev`, abrir `/precificacao` com um projeto ML, trocar pra "Por preço manual", confirmar que a grade aparece pré-preenchida, ajustar um preço e gerar — checar que o resultado reflete o preço digitado (não uma margem).

- [ ] **Step 8: Commit**

```bash
git add components/ManualPriceGrid.tsx app/precificacao/page.tsx components/MlPricingPanel.tsx app/api/projects/\[id\]/generate-ml-prices/route.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(pricing): modo de geracao por preco manual no Mercado Livre"
```

---

### Task 4: Modo manual no TikTok Shop

**Files:**
- Modify: `app/precificacao/page.tsx` (passar `manualPricingProducts` também pro painel TikTok)
- Modify: `components/TikTokPricingPanel.tsx`
- Modify: `app/api/projects/[id]/generate-tiktok-prices/route.ts`
- Test: `tests/generate-tiktok-prices-route.test.ts` (adicionar um caso)

**Interfaces:**
- Consumes: `ManualPriceGrid`/`ManualPriceGridProduct` (Task 3), `parseManualPrices` (Task 1), `evaluateTikTokPrice` (já existe em `@/lib/tiktok-pricing`).
- Produces: `POST /api/projects/[id]/generate-tiktok-prices` aceita `{ mode?: "margin" | "manual", manualPrices?: Record<string, number> }`.

- [ ] **Step 1: Passar a lista de produtos pro painel TikTok**

Em `app/precificacao/page.tsx`, trocar a linha 226 de:

```tsx
<TikTokPricingPanel projectId={currentProject.id} />
```

para:

```tsx
<TikTokPricingPanel projectId={currentProject.id} manualPricingProducts={manualPricingProducts} />
```

(`manualPricingProducts` já foi computado no Task 3, Step 2 — reaproveitado aqui sem recalcular).

- [ ] **Step 2: Reescrever `components/TikTokPricingPanel.tsx`**

```tsx
"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { parseBrazilianNumber } from "@/lib/utils";

export function TikTokPricingPanel({
  projectId,
  manualPricingProducts
}: {
  projectId: string;
  manualPricingProducts: ManualPriceGridProduct[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState("20");
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [generationLoading, setGenerationLoading] = useState(false);
  const [generationMessage, setGenerationMessage] = useState("");
  const generationEpochRef = useRef(0);

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") continue;
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setGenerationMessage(`Preço manual inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    return payload;
  }

  async function generate() {
    if (generationLoading) {
      return;
    }
    const body: Record<string, unknown> = {
      taxPercent: Number(taxPercent),
      extraPercent: Number(extraPercent),
      extraFixedFee: Number(extraFixedFee)
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload();
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = Number(marginPercent);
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
          body: JSON.stringify(body)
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

      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button
          type="button"
          onClick={() => setMode("margin")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}
        >
          Por margem
        </button>
        <button
          type="button"
          onClick={() => setMode("manual")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}
        >
          Por preço manual
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && (
          <NumberField
            label="Margem %"
            value={marginPercent}
            onChange={setMarginPercent}
          />
        )}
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
          disabled={generationLoading}
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
      </div>
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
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

- [ ] **Step 3: Modo manual na rota `generate-tiktok-prices`**

Em `app/api/projects/[id]/generate-tiktok-prices/route.ts`, importar `evaluateTikTokPrice` (já existe `findMinimumTikTokPrice` importado) e `parseManualPrices`:

```ts
import {
  evaluateTikTokPrice,
  findMinimumTikTokPrice,
  TIKTOK_POLICY_VERSION
} from "@/lib/tiktok-pricing";
import { parseManualPrices } from "@/lib/manual-pricing";
```

Trocar o tipo `GenerateTikTokBody` (linhas 15-20) e a função `parseBody` (linhas 69-92) por:

```ts
type GenerateTikTokBody = {
  mode: "margin" | "manual";
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
  manualPrices: Map<string, number>;
};

function parseBody(value: unknown): GenerateTikTokBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const mode = body.mode === "manual" ? "manual" : "margin";
  const marginPercent = mode === "manual" ? 0 : readNonNegativeNumber(body.marginPercent);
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
    mode,
    marginPercent,
    taxPercent,
    manualPrices: parseManualPrices(body.manualPrices),
    ...(extraPercent === undefined ? {} : { extraPercent }),
    ...(extraFixedFee === undefined ? {} : { extraFixedFee })
  };
}
```

Trocar a assinatura e o corpo de `calculateProduct` (linhas 106-174) por:

```ts
function calculateProduct(
  product: TikTokProduct,
  runId: string,
  body: GenerateTikTokBody,
  manualPrice: number | undefined
): PersistedTikTokResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (cost == null || cost <= 0) return null;

  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost, "cost");
  const currentPrice = product.price == null
    ? null
    : centsToMoney(moneyToCents(product.price, "currentPrice"));
  const taxBps = percentToBasisPoints(body.taxPercent, "taxPercent");
  const extraPercentBps = percentToBasisPoints(extraPercent, "extraPercent");
  const extraFixedCents = moneyToCents(extraFixedFee, "extraFixedFee");
  const normalizedCost = centsToMoney(costCents);
  const normalizedTaxPercent = basisPointsToPercent(taxBps);
  const normalizedExtraPercent = basisPointsToPercent(extraPercentBps);
  const normalizedExtraFixedFee = centsToMoney(extraFixedCents);

  const scenario = body.mode === "manual"
    ? evaluateTikTokPrice({
        priceCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumTikTokPrice({
        costCents,
        desiredMarginBps: percentToBasisPoints(body.marginPercent, "marginPercent"),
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
      desiredMarginPercent: body.mode === "manual" ? null : basisPointsToPercent(percentToBasisPoints(body.marginPercent, "marginPercent")),
      rawInput: JSON.stringify({
        cost: normalizedCost,
        currentPrice,
        mode: body.mode,
        taxPercent: normalizedTaxPercent,
        extraPercent: normalizedExtraPercent,
        extraFixedFee: normalizedExtraFixedFee
      }),
      rawMarketplaceFee: JSON.stringify(scenario.fees),
      status: "ok"
    }
  };
}
```

E, dentro do `POST` (loop principal, linhas 239-277), logo depois do bloco existente de "sem custo válido", adicionar a checagem de preço manual e passar `manualPrice` pra `calculateProduct`:

```ts
for (const product of products) {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (cost == null || cost <= 0) {
    skipped++;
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
  const manualPrice = body.mode === "manual" ? body.manualPrices.get(product.id) : undefined;
  if (body.mode === "manual" && (manualPrice == null || manualPrice <= 0)) {
    skipped++;
    await prisma.pricingProductResult.create({
      data: {
        pricingRunId: run.id,
        productReviewId: product.id,
        sku: product.sku,
        productName: product.originalName,
        cost,
        currentPrice: product.price,
        error: "Preço manual não informado para este produto.",
        status: "error"
      }
    });
    continue;
  }
  try {
    const result = calculateProduct(product, run.id, body, manualPrice);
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
```

- [ ] **Step 4: Adicionar um teste leve de modo manual**

Em `tests/generate-tiktok-prices-route.test.ts`, adicionar (reaproveitando `request`/`parent`/`pricingProductResultCreate` já declarados no arquivo):

```ts
it("modo manual usa o preco informado em vez de resolver pela margem", async () => {
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(canAccessProject).mockReturnValue(true);
  projectFindUnique.mockResolvedValue(project);
  productFindMany.mockResolvedValue([parent]);
  pricingRunCreate.mockResolvedValue({ id: "run1" });

  const response = await POST(
    request({ mode: "manual", manualPrices: { parent1: 79.9 }, taxPercent: 0 }),
    { params: Promise.resolve({ id: "proj1" }) }
  );

  expect(response.status).toBe(200);
  expect(pricingProductResultCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 79.9, desiredMarginPercent: null })
    })
  );
});
```

Ajustar contra o conteúdo real do arquivo (nomes dos mocks/fixtures) antes de rodar — abrir o arquivo primeiro.

- [ ] **Step 5: Rodar os testes e checar tipos**

Run: `npx tsc --noEmit && npx vitest run tests/generate-tiktok-prices-route.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add app/precificacao/page.tsx components/TikTokPricingPanel.tsx app/api/projects/\[id\]/generate-tiktok-prices/route.ts tests/generate-tiktok-prices-route.test.ts
git commit -m "feat(pricing): modo de geracao por preco manual no TikTok Shop"
```

---

### Task 5: Modo manual na Shopee

**Files:**
- Modify: `app/precificacao/page.tsx` (passar `manualPricingProducts` também pro painel Shopee)
- Modify: `components/ShopeePricingPanel.tsx`
- Modify: `app/api/projects/[id]/generate-shopee-prices/route.ts`
- Test: `tests/generate-shopee-prices-route.test.ts` (adicionar um caso)

**Interfaces:**
- Consumes: `ManualPriceGrid`/`ManualPriceGridProduct` (Task 3), `parseManualPrices` (Task 1), `evaluateShopeePrice` (já existe em `@/lib/shopee-pricing`).
- Produces: `POST /api/projects/[id]/generate-shopee-prices` aceita `{ mode?: "margin" | "manual", manualPrices?: Record<string, number> }`.

- [ ] **Step 1: Passar a lista de produtos pro painel Shopee**

Em `app/precificacao/page.tsx`, trocar a linha 224 de:

```tsx
<ShopeePricingPanel projectId={currentProject.id} />
```

para:

```tsx
<ShopeePricingPanel projectId={currentProject.id} manualPricingProducts={manualPricingProducts} />
```

- [ ] **Step 2: Reescrever `components/ShopeePricingPanel.tsx`**

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { parseBrazilianNumber } from "@/lib/utils";

type ShopeeSellerType = "cnpj" | "cpf_under_450" | "cpf_over_450";

type MarketplaceConfig = {
  marketplace: string;
  blingStoreId: string | null;
  sellerType: string | null;
};

const sellerTypes = new Set<ShopeeSellerType>([
  "cnpj",
  "cpf_under_450",
  "cpf_over_450"
]);

function normalizeSellerType(value: string | null | undefined): ShopeeSellerType {
  return sellerTypes.has(value as ShopeeSellerType)
    ? value as ShopeeSellerType
    : "cnpj";
}

export function ShopeePricingPanel({
  projectId,
  manualPricingProducts
}: {
  projectId: string;
  manualPricingProducts: ManualPriceGridProduct[];
}) {
  const router = useRouter();
  const [sellerType, setSellerType] = useState<ShopeeSellerType>("cnpj");
  const [blingStoreId, setBlingStoreId] = useState<string | null>(null);
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState("20");
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [configLoading, setConfigLoading] = useState(true);
  const [configSaving, setConfigSaving] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [generationLoading, setGenerationLoading] = useState(false);
  const [configMessage, setConfigMessage] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const configEpochRef = useRef(0);
  const generationEpochRef = useRef(0);

  useEffect(() => {
    const configEpoch = ++configEpochRef.current;
    ++generationEpochRef.current;
    const controller = new AbortController();

    setSellerType("cnpj");
    setBlingStoreId(null);
    setConfigLoading(true);
    setConfigSaving(false);
    setConfigReady(false);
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
          throw new Error(data.error || "Falha ao carregar a configuração Shopee.");
        }
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        const config = (data.configs as MarketplaceConfig[] | undefined)
          ?.find((item) => item.marketplace === "shopee");
        if (config) {
          setSellerType(normalizeSellerType(config.sellerType));
          setBlingStoreId(config.blingStoreId);
        }
        setConfigReady(true);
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
            : "Falha ao carregar a configuração Shopee."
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

  async function updateSellerType(next: ShopeeSellerType) {
    if (
      configLoading ||
      configSaving ||
      !configReady ||
      generationLoading ||
      next === sellerType
    ) {
      return;
    }
    if (!blingStoreId) {
      setConfigMessage(
        "Configure a loja Shopee do projeto antes de salvar o tipo de vendedor."
      );
      return;
    }

    const configEpoch = configEpochRef.current;
    setConfigSaving(true);
    setConfigReady(false);
    setConfigMessage("");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/marketplace-config/shopee`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ blingStoreId, sellerType: next })
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao salvar o tipo de vendedor.");
      }
      if (configEpoch !== configEpochRef.current) return;
      setSellerType(next);
      setConfigMessage("Tipo de vendedor salvo.");
      router.refresh();
    } catch (error) {
      if (configEpoch !== configEpochRef.current) return;
      setConfigMessage(
        error instanceof Error
          ? error.message
          : "Falha ao salvar o tipo de vendedor."
      );
    } finally {
      if (configEpoch === configEpochRef.current) {
        setConfigSaving(false);
        setConfigReady(true);
      }
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") continue;
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setGenerationMessage(`Preço manual inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    return payload;
  }

  async function generate() {
    if (
      configLoading ||
      configSaving ||
      !configReady ||
      generationLoading
    ) {
      return;
    }
    const body: Record<string, unknown> = {
      taxPercent: Number(taxPercent),
      extraPercent: Number(extraPercent),
      extraFixedFee: Number(extraFixedFee)
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload();
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = Number(marginPercent);
    }

    const configEpoch = configEpochRef.current;
    const generationEpoch = ++generationEpochRef.current;
    setGenerationLoading(true);
    setGenerationMessage("Gerando preços Shopee...");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/generate-shopee-prices`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao gerar preços Shopee.");
      }
      if (
        configEpoch !== configEpochRef.current ||
        generationEpoch !== generationEpochRef.current
      ) {
        return;
      }
      setGenerationMessage(
        `Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`
      );
      router.refresh();
    } catch (error) {
      if (
        configEpoch !== configEpochRef.current ||
        generationEpoch !== generationEpochRef.current
      ) {
        return;
      }
      setGenerationMessage(
        error instanceof Error ? error.message : "Falha ao gerar preços Shopee."
      );
    } finally {
      if (
        configEpoch === configEpochRef.current &&
        generationEpoch === generationEpochRef.current
      ) {
        setGenerationLoading(false);
      }
    }
  }

  return (
    <section
      className="border-y py-4"
      style={{ borderColor: "var(--line)" }}
      aria-labelledby="shopee-pricing-rules-title"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2
          id="shopee-pricing-rules-title"
          className="text-base font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Regras desta rodada
        </h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Aplique o tipo de vendedor, a margem e os encargos da Shopee.
        </p>
      </div>

      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button
          type="button"
          onClick={() => setMode("margin")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}
        >
          Por margem
        </button>
        <button
          type="button"
          onClick={() => setMode("manual")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}
        >
          Por preço manual
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de vendedor
          <Select
            className="mt-1 h-9 w-64"
            value={sellerType}
            disabled={
              configLoading ||
              configSaving ||
              !configReady ||
              generationLoading
            }
            onChange={(event) => {
              void updateSellerType(event.target.value as ShopeeSellerType);
            }}
          >
            <option value="cnpj">CNPJ</option>
            <option value="cpf_under_450">CPF até 450 pedidos em 90 dias</option>
            <option value="cpf_over_450">CPF acima de 450 pedidos em 90 dias</option>
          </Select>
        </label>
        {mode === "margin" && (
          <NumberField
            label="Margem %"
            value={marginPercent}
            onChange={setMarginPercent}
          />
        )}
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
          disabled={
            generationLoading ||
            configLoading ||
            configSaving ||
            !configReady
          }
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação Shopee"}
        </Button>
      </div>
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
      )}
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

- [ ] **Step 3: Modo manual na rota `generate-shopee-prices`**

No topo de `app/api/projects/[id]/generate-shopee-prices/route.ts`, ajustar os imports:

```ts
import {
  evaluateShopeePrice,
  findMinimumShopeePrice,
  SHOPEE_POLICY_VERSION,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
import { parseManualPrices } from "@/lib/manual-pricing";
import { readProductCost } from "@/lib/product-cost";
```

Remover a função local `readCost` (era duplicada do Task 1) e trocar o tipo `GenerateShopeeBody` + `parseBody` por:

```ts
type GenerateShopeeBody = {
  mode: "margin" | "manual";
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
  manualPrices: Map<string, number>;
};

function parseBody(value: unknown): GenerateShopeeBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const mode = body.mode === "manual" ? "manual" : "margin";
  const marginPercent = mode === "manual" ? 0 : readNonNegativeNumber(body.marginPercent);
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
    mode,
    marginPercent,
    taxPercent,
    manualPrices: parseManualPrices(body.manualPrices),
    ...(extraPercent === undefined ? {} : { extraPercent }),
    ...(extraFixedFee === undefined ? {} : { extraFixedFee })
  };
}
```

Trocar a assinatura e o corpo de `calculateProduct` por:

```ts
function calculateProduct(
  product: ShopeeProduct,
  runId: string,
  sellerType: ShopeeSellerType,
  body: GenerateShopeeBody,
  manualPrice: number | undefined
): PersistedShopeeResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (cost == null || cost <= 0) return null;

  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost, "cost");
  const currentPrice = product.price == null
    ? null
    : centsToMoney(moneyToCents(product.price, "currentPrice"));
  const taxBps = percentToBasisPoints(
    body.taxPercent,
    "taxPercent"
  );
  const extraPercentBps = percentToBasisPoints(
    extraPercent,
    "extraPercent"
  );
  const extraFixedCents = moneyToCents(
    extraFixedFee,
    "extraFixedFee"
  );
  const normalizedCost = centsToMoney(costCents);
  const normalizedTaxPercent = basisPointsToPercent(taxBps);
  const normalizedExtraPercent = basisPointsToPercent(
    extraPercentBps
  );
  const normalizedExtraFixedFee = centsToMoney(extraFixedCents);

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
        costCents,
        sellerType,
        desiredMarginBps: percentToBasisPoints(body.marginPercent, "marginPercent"),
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
      marketplaceFeePercent: basisPointsToPercent(
        scenario.fees.percentBps
      ),
      marketplaceFeeAmount: centsToMoney(
        scenario.fees.percentFeeCents
      ),
      fixedFeeAmount: centsToMoney(scenario.fees.fixedFeeCents),
      shippingCostAmount: centsToMoney(
        scenario.sellerShippingCostCents
      ),
      buyerFreeShipping: false,
      taxPercent: normalizedTaxPercent,
      extraFixedFee: normalizedExtraFixedFee,
      extraPercent: normalizedExtraPercent,
      desiredMarginPercent: body.mode === "manual" ? null : basisPointsToPercent(percentToBasisPoints(body.marginPercent, "marginPercent")),
      rawInput: JSON.stringify({
        cost: normalizedCost,
        currentPrice,
        mode: body.mode,
        taxPercent: normalizedTaxPercent,
        extraPercent: normalizedExtraPercent,
        extraFixedFee: normalizedExtraFixedFee
      }),
      rawMarketplaceFee: JSON.stringify(scenario.fees),
      status: "ok"
    }
  };
}
```

No loop principal do `POST` (dentro de `for (const product of products) {...}`), trocar `readCost(raw)` por `readProductCost(raw)` e adicionar a checagem de preço manual ausente logo depois do bloco de "sem custo válido", passando `manualPrice` como quinto argumento pra `calculateProduct`:

```ts
for (const product of products) {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (cost == null || cost <= 0) {
    skipped++;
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
  const manualPrice = body.mode === "manual" ? body.manualPrices.get(product.id) : undefined;
  if (body.mode === "manual" && (manualPrice == null || manualPrice <= 0)) {
    skipped++;
    await prisma.pricingProductResult.create({
      data: {
        pricingRunId: run.id,
        productReviewId: product.id,
        sku: product.sku,
        productName: product.originalName,
        cost,
        currentPrice: product.price,
        error: "Preço manual não informado para este produto.",
        status: "error"
      }
    });
    continue;
  }
  try {
    const result = calculateProduct(
      product,
      run.id,
      sellerType,
      body,
      manualPrice
    );
    if (!result) {
      skipped++;
      continue;
    }
    results.push(result);
  } catch (error) {
    console.error(
      `[generate-shopee-prices] falha ao precificar produto ${product.id}:`,
      error instanceof Error ? error.message : error
    );
    failed++;
  }
}
```

- [ ] **Step 4: Adicionar um teste leve de modo manual**

Em `tests/generate-shopee-prices-route.test.ts`, o arquivo já declara `user`, `project`, `parent` (produto com custo `50,00`), `configFindUnique`, `productFindMany`, `pricingRunCreate`, `pricingProductResultCreate` e a função `request(body)`. Adicionar, dentro do `describe` existente:

```ts
it("modo manual usa o preco informado em vez de resolver pela margem", async () => {
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(canAccessProject).mockReturnValue(true);
  projectFindUnique.mockResolvedValue(project);
  configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
  productFindMany.mockResolvedValue([parent]);
  pricingRunCreate.mockResolvedValue({ id: "run1" });

  const response = await POST(
    request({ mode: "manual", manualPrices: { parent1: 79.9 }, taxPercent: 0 }),
    { params: Promise.resolve({ id: "proj1" }) }
  );

  expect(response.status).toBe(200);
  expect(pricingProductResultCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ suggestedPrice: 79.9, desiredMarginPercent: null })
    })
  );
});
```

- [ ] **Step 5: Rodar os testes e checar tipos**

Run: `npx tsc --noEmit && npx vitest run tests/generate-shopee-prices-route.test.ts`
Expected: PASS

- [ ] **Step 6: Rodar a suíte inteira uma vez, de ponta a ponta**

Run: `npx vitest run`
Expected: PASS (nenhuma regressão nas outras suítes)

- [ ] **Step 7: Verificação manual**

Repetir a verificação manual do Task 3 Step 7 pros painéis TikTok e Shopee.

- [ ] **Step 8: Commit**

```bash
git add app/precificacao/page.tsx components/ShopeePricingPanel.tsx app/api/projects/\[id\]/generate-shopee-prices/route.ts tests/generate-shopee-prices-route.test.ts
git commit -m "feat(pricing): modo de geracao por preco manual na Shopee"
```

## Self-Review Notes

- Cobertura da spec (Feature 2): escopo nos três marketplaces → Tasks 3-5; toggle "por margem"/"por preço manual" → cada painel; grade pré-populada com o preço atual/sugerido → `ManualPriceGrid` + carga de dados no Task 3 Step 2; reaproveitar as funções de avaliação já existentes por marketplace → Tasks 2-5, nenhum motor de cálculo novo; produto sem preço manual grava erro claro → checagem explícita em cada rota; sem migration → `mode`/`manualPrices` nunca tocam o schema Prisma.
- Ponto de atenção corrigido durante o planejamento: `desiredMarginPercent` precisa ser sobrescrito explicitamente pra `null` no modo manual em todas as três rotas — o parsing padrão de uma margem ausente (`parsePercent(undefined)` em `lib/pricing-engine.ts`) resolve pra `0`, não `null`, e `0` é tratado de forma diferente de `null` na view de decisão (`lib/pricing-decision-view.ts`/`PricingDecisionTable.tsx:311`). Todas as três rotas fazem essa sobrescrita explícita.
- Tipos consistentes: `ManualPriceGridProduct` (Task 3) é o mesmo tipo usado em `MlPricingPanel`, `TikTokPricingPanel` e `ShopeePricingPanel` (Tasks 3-5), sem variação de nome de campo entre eles.
