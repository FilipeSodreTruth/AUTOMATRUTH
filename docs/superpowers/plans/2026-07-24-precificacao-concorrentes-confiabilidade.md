# Precificação por projeto: confiabilidade de concorrentes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Melhorar a confiabilidade da busca de concorrentes ML no fluxo "Gerar preços ML" por projeto — priorizando vínculos de anúncio já confirmados na curadoria e validando candidatos de catálogo por IA — e dar a esse fluxo a mesma revisão de concorrentes que o fluxo avulso já tem.

**Architecture:** O fluxo por projeto passa a criar um `PricingRun`/`PricingProductResult`/`PricingCompetitor` por baixo dos panos (reaproveitando 100% da tela de revisão `PricingCompetitorReview` já existente), em vez de só gravar agregados no `ProductReview`. Dentro de `lib/pricing-engine.ts`, um novo passo `resolveCatalogProducts` decide a fonte de concorrentes por uma escada de prioridade (vínculo confirmado → vínculo fraco + validação por IA → busca heurística + validação por IA), só ativada quando um `productReviewId` é passado — o fluxo avulso continua bit-a-bit idêntico.

**Tech Stack:** Next.js 15 App Router, TypeScript, Prisma 5 + PostgreSQL, Vitest, OpenRouter (chamada de IA já usada no app).

## Global Constraints

- A fórmula de preço sugerido (`calculateSuggestedPrice`) não muda — continua custo + taxas + margem, sem usar concorrentes como input.
- O fluxo avulso (`calculatePricingForRow` chamado **sem** `productReviewId`) tem que se comportar exatamente como hoje — nenhuma mudança de resultado para quem usa `/precificacao` via planilha própria.
- Vínculo confirmado (`ReviewDecision.decision === "confirmed"`) pula a validação por IA inteiramente — usa direto.
- Vínculo fraco (`partial_reference` | `visual_reference` | `manual_source`) entra como candidato de alta prioridade, mas passa pela validação por IA como qualquer outro candidato.
- A validação por IA é **fail-safe**: qualquer erro (rede, HTTP não-ok, parse, sem `AI_API_KEY`) resulta em "nenhum candidato confirmado" — nunca aceita um candidato por causa de uma falha.
- Vínculo confirmado que aponta pra um item/produto que não existe mais no ML retorna **lista vazia** de candidatos (cai em "sem concorrente confiável"), não tenta a busca heurística como alternativa.
- Acesso a uma `PricingRun` de projeto é por `canAccessProject` (mesma regra de produtos/export do projeto), não por `userId` dono da rodada.
- Migrations são aditivas (colunas nullable) — sem impacto em dados existentes.

---

## Task 1: Schema — `PricingRun.projectId` e `PricingProductResult.productReviewId`

**Files:**
- Modify: `prisma/schema.prisma` (models `PricingRun`, `PricingProductResult`, `Project`, `ProductReview`)
- Create: `prisma/migrations/20260724180000_pricing_run_project_link/migration.sql`

**Interfaces:**
- Produces: campos `PricingRun.projectId: string | null` e `PricingProductResult.productReviewId: string | null` disponíveis no Prisma Client para as demais tasks.

- [ ] **Step 1: Adicionar os campos no schema**

Em `prisma/schema.prisma`, no model `PricingRun`, adicionar `projectId` e a relação (logo depois de `userId`):

```prisma
model PricingRun {
  id        String                 @id @default(cuid())
  name      String?
  userId    String?                // dono da rodada: cada usuario ve so as suas (admin ve todas)
  projectId String?                // rodada disparada por "Gerar precos ML" num projeto - visivel para quem tem acesso ao projeto, nao so quem clicou
  status    String                 @default("processing")
  totalRows Int                    @default(0)
  okRows    Int                    @default(0)
  errorRows Int                    @default(0)
  createdAt DateTime               @default(now())
  updatedAt DateTime               @updatedAt
  project   Project?               @relation(fields: [projectId], references: [id], onDelete: SetNull)
  results   PricingProductResult[]
}
```

No model `PricingProductResult`, adicionar `productReviewId` e a relação (logo depois de `pricingRunId`):

```prisma
model PricingProductResult {
  id                    String                @id @default(cuid())
  pricingRunId          String
  productReviewId       String?               // link de volta pro produto original (fluxo por projeto) - usado pra sincronizar os agregados
  rowNumber             Int?
  sku                   String?
  productName           String
  categoryId            String?
  categoryName          String?
  catalogProductId      String?
  cost                  Float?
  currentPrice          Float?
  suggestedPrice        Float?
  competitorAverage     Float?
  competitorMin         Float?
  competitorMax         Float?
  competitorCount       Int                   @default(0)
  marketplaceFeePercent Float?
  marketplaceFeeAmount  Float?
  fixedFeeAmount        Float?
  shippingCostAmount    Float?
  taxPercent            Float?
  extraFixedFee         Float?
  extraPercent          Float?
  desiredMarginPercent  Float?
  differenceAmount      Float?
  differencePercent     Float?
  competitivenessStatus String?
  listingTypeId         String?
  rawInput              String?
  rawMarketplaceFee     String?
  error                 String?
  status                String                @default("ok")
  createdAt             DateTime              @default(now())
  pricingRun            PricingRun            @relation(fields: [pricingRunId], references: [id], onDelete: Cascade)
  productReview         ProductReview?        @relation(fields: [productReviewId], references: [id], onDelete: SetNull)
  competitors           PricingCompetitor[]
}
```

No model `Project` (perto de `products ProductReview[]`), adicionar:

```prisma
  pricingRuns   PricingRun[]
```

No model `ProductReview` (perto de `exports ExportStatus[]`), adicionar:

```prisma
  pricingResults     PricingProductResult[]
```

- [ ] **Step 2: Criar a migration manualmente**

Criar `prisma/migrations/20260724180000_pricing_run_project_link/migration.sql`:

```sql
-- Precificacao por projeto: PricingRun ganha projectId (rodadas disparadas por
-- "Gerar precos ML" ficam visiveis para todo mundo com acesso ao projeto, nao
-- so quem clicou) e PricingProductResult ganha productReviewId (sincroniza
-- agregados de volta no ProductReview). Nullable/aditivo: rodadas avulsas
-- existentes continuam com projectId/productReviewId NULL.
ALTER TABLE "PricingRun" ADD COLUMN "projectId" TEXT;
ALTER TABLE "PricingRun" ADD CONSTRAINT "PricingRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PricingProductResult" ADD COLUMN "productReviewId" TEXT;
ALTER TABLE "PricingProductResult" ADD CONSTRAINT "PricingProductResult_productReviewId_fkey" FOREIGN KEY ("productReviewId") REFERENCES "ProductReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 3: Aplicar a migration e gerar o client**

Run: `npx prisma migrate deploy && npx prisma generate`
Expected: `1 migration found... Applied` e `Generated Prisma Client`.

- [ ] **Step 4: Confirmar que o client reconhece os campos novos**

Run: `npx tsc --noEmit -p . 2>&1 | head -20`
Expected: sem erros novos relacionados a `PricingRun`/`PricingProductResult`.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260724180000_pricing_run_project_link
git commit -m "feat(db): PricingRun.projectId e PricingProductResult.productReviewId"
```

---

## Task 2: `lib/pricing-competitor-source.ts` — resolver vínculo já confirmado na curadoria

**Files:**
- Create: `lib/pricing-competitor-source.ts`
- Test: `tests/pricing-competitor-source.test.ts`

**Interfaces:**
- Consumes: `prisma.reviewDecision.findFirst` (Prisma Client, modelo `ReviewDecision` com relação `candidate` para `MercadoLivreCandidate` — campos `mlProductId`, `mlItemId`, `title`, `name`).
- Produces: `resolveCompetitorSource(productReviewId: string): Promise<LinkedCompetitorSource | null>` e o tipo `LinkedCompetitorSource { catalogProductId?: string; mlItemId?: string; title?: string; skipAiValidation: boolean }` — usados pela Task 4.

- [ ] **Step 1: Escrever os testes**

Criar `tests/pricing-competitor-source.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { reviewDecision: { findFirst } } }));

import { resolveCompetitorSource } from "@/lib/pricing-competitor-source";

beforeEach(() => {
  findFirst.mockReset();
});

describe("resolveCompetitorSource", () => {
  it("decisao confirmed retorna vinculo com skipAiValidation=true", async () => {
    findFirst.mockResolvedValue({
      decision: "confirmed",
      candidate: { mlProductId: "MLB1", mlItemId: "MLB456789", title: "Produto X", name: null }
    });
    const source = await resolveCompetitorSource("pr1");
    expect(source).toEqual({ catalogProductId: "MLB1", mlItemId: "MLB456789", title: "Produto X", skipAiValidation: true });
  });

  it("decisao partial_reference retorna vinculo fraco com skipAiValidation=false", async () => {
    findFirst.mockResolvedValue({
      decision: "partial_reference",
      candidate: { mlProductId: null, mlItemId: "MLB456789", title: null, name: "Produto Y" }
    });
    const source = await resolveCompetitorSource("pr1");
    expect(source).toEqual({ catalogProductId: undefined, mlItemId: "MLB456789", title: "Produto Y", skipAiValidation: false });
  });

  it("decisao visual_reference conta como vinculo fraco", async () => {
    findFirst.mockResolvedValue({ decision: "visual_reference", candidate: { title: "V" } });
    expect((await resolveCompetitorSource("pr1"))?.skipAiValidation).toBe(false);
  });

  it("decisao manual_source conta como vinculo fraco", async () => {
    findFirst.mockResolvedValue({ decision: "manual_source", candidate: { title: "M" } });
    expect((await resolveCompetitorSource("pr1"))?.skipAiValidation).toBe(false);
  });

  it("sem ReviewDecision nenhuma retorna null", async () => {
    findFirst.mockResolvedValue(null);
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("decisao sem candidate vinculado (candidateId null) retorna null", async () => {
    findFirst.mockResolvedValue({ decision: "confirmed", candidate: null });
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("decisao com valor fora da lista conhecida (ex: rejected) retorna null", async () => {
    findFirst.mockResolvedValue({ decision: "rejected", candidate: { title: "Z" } });
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("busca a decisao mais recente do produto, com o candidate incluido", async () => {
    findFirst.mockResolvedValue(null);
    await resolveCompetitorSource("pr1");
    expect(findFirst).toHaveBeenCalledWith({
      where: { productReviewId: "pr1" },
      orderBy: { createdAt: "desc" },
      include: { candidate: true }
    });
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/pricing-competitor-source.test.ts`
Expected: FAIL — módulo `@/lib/pricing-competitor-source` não existe.

- [ ] **Step 3: Implementar**

Criar `lib/pricing-competitor-source.ts`:

```typescript
import { prisma } from "@/lib/prisma";

export interface LinkedCompetitorSource {
  catalogProductId?: string;
  mlItemId?: string;
  title?: string;
  // true = decisao "confirmed" (humano ja confirmou este anuncio na curadoria) -
  // pula a validacao por IA. false = vinculo fraco, ainda passa pela validacao.
  skipAiValidation: boolean;
}

const CONFIRMED_DECISIONS = new Set(["confirmed"]);
const WEAK_DECISIONS = new Set(["partial_reference", "visual_reference", "manual_source"]);

// Busca a decisao de curadoria mais recente do produto e, se ela apontar pra um
// MercadoLivreCandidate, devolve um sinal de alta confianca pra achar concorrentes -
// evita repetir a busca por dominio/titulo quando o anuncio ja foi confirmado.
export async function resolveCompetitorSource(productReviewId: string): Promise<LinkedCompetitorSource | null> {
  const decision = await prisma.reviewDecision.findFirst({
    where: { productReviewId },
    orderBy: { createdAt: "desc" },
    include: { candidate: true }
  });
  if (!decision || !decision.candidate) return null;

  const candidate = decision.candidate;
  const title = candidate.title || candidate.name || undefined;

  if (CONFIRMED_DECISIONS.has(decision.decision)) {
    return {
      catalogProductId: candidate.mlProductId ?? undefined,
      mlItemId: candidate.mlItemId ?? undefined,
      title,
      skipAiValidation: true
    };
  }

  if (WEAK_DECISIONS.has(decision.decision)) {
    return {
      catalogProductId: candidate.mlProductId ?? undefined,
      mlItemId: candidate.mlItemId ?? undefined,
      title,
      skipAiValidation: false
    };
  }

  return null;
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/pricing-competitor-source.test.ts`
Expected: PASS (8 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/pricing-competitor-source.ts tests/pricing-competitor-source.test.ts
git commit -m "feat(precificacao): resolve vinculo de anuncio ja confirmado na curadoria"
```

---

## Task 3: `lib/pricing-catalog-validation.ts` — validação de candidatos por IA

**Files:**
- Create: `lib/pricing-catalog-validation.ts`
- Test: `tests/pricing-catalog-validation.test.ts`

**Interfaces:**
- Consumes: `fetch` global (chamada HTTP direta ao OpenRouter, mesmo padrão de `lib/enrich-product.ts`), envs `AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`/`APP_BASE_URL`.
- Produces: `validateCatalogCandidates(referenceName: string, referenceBrand: string | undefined, candidates: CatalogCandidate[]): Promise<CatalogCandidate[]>` e o tipo `CatalogCandidate { id?: string; catalog_product_id?: string; name?: string; [key: string]: unknown }` — usados pela Task 4.

- [ ] **Step 1: Escrever os testes**

Criar `tests/pricing-catalog-validation.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validateCatalogCandidates } from "@/lib/pricing-catalog-validation";

const originalFetch = global.fetch;

beforeEach(() => {
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
});

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.AI_API_KEY;
  delete process.env.AI_MODEL;
});

function mockAiResponse(content: string, ok = true) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    json: async () => ({ choices: [{ message: { content } }] })
  }) as any;
}

describe("validateCatalogCandidates", () => {
  it("retorna so os candidatos confirmados pela IA (por indice, base 1)", async () => {
    mockAiResponse('{"matches":[2]}');
    const candidates = [{ id: "A", name: "Produto A" }, { id: "B", name: "Produto B" }];
    const result = await validateCatalogCandidates("Produto B", undefined, candidates);
    expect(result).toEqual([{ id: "B", name: "Produto B" }]);
  });

  it("nenhum candidato confirmado retorna lista vazia", async () => {
    mockAiResponse('{"matches":[]}');
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("resposta com markdown/code fence ainda e parseada", async () => {
    mockAiResponse('```json\n{"matches":[1]}\n```');
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([{ id: "A", name: "A" }]);
  });

  it("falha de rede: retorna vazio (fail-safe), nunca lanca", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("network down")) as any;
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("resposta HTTP nao-ok: retorna vazio", async () => {
    mockAiResponse('{"matches":[1]}', false);
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("JSON invalido na resposta: retorna vazio", async () => {
    mockAiResponse("nao e json");
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
  });

  it("sem AI_API_KEY configurada: retorna vazio sem chamar fetch", async () => {
    delete process.env.AI_API_KEY;
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, [{ id: "A", name: "A" }]);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("lista de candidatos vazia: retorna vazio sem chamar a IA", async () => {
    global.fetch = vi.fn() as any;
    const result = await validateCatalogCandidates("X", undefined, []);
    expect(result).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("candidato sem id/catalog_product_id e ignorado antes de chamar a IA", async () => {
    mockAiResponse('{"matches":[1]}');
    const result = await validateCatalogCandidates("X", undefined, [{ name: "Sem id" }, { id: "A", name: "A" }]);
    // so 1 candidato valido foi enviado (o com id) -> indice 1 = "A"
    expect(result).toEqual([{ id: "A", name: "A" }]);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/pricing-catalog-validation.test.ts`
Expected: FAIL — módulo `@/lib/pricing-catalog-validation` não existe.

- [ ] **Step 3: Implementar**

Criar `lib/pricing-catalog-validation.ts`:

```typescript
export interface CatalogCandidate {
  id?: string;
  catalog_product_id?: string;
  name?: string;
  [key: string]: unknown;
}

// Confirma quais candidatos de catalogo (achados por GTIN/dominio/titulo, ou
// semeados por um vinculo fraco da curadoria) sao REALMENTE o mesmo produto,
// usando a mesma IA ja configurada no app (lib/enrich-product.ts usa o mesmo
// padrao). Fail-safe: qualquer erro (rede, HTTP, parse, sem AI_API_KEY) retorna
// lista vazia - nunca aceita um candidato por causa de uma falha da IA.
export async function validateCatalogCandidates(
  referenceName: string,
  referenceBrand: string | undefined,
  candidates: CatalogCandidate[]
): Promise<CatalogCandidate[]> {
  const withId = candidates.filter((c) => c.id || c.catalog_product_id);
  if (!withId.length) return [];

  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) return [];

  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "google/gemini-3-flash-preview";

  const prompt = [
    `Produto de referencia: "${referenceName}"${referenceBrand ? ` (marca: ${referenceBrand})` : ""}`,
    "",
    "Candidatos encontrados no catalogo do Mercado Livre:",
    ...withId.map((c, i) => `${i + 1}. ${c.name || "(sem titulo)"}`),
    "",
    'Responda SOMENTE JSON: { "matches": [numeros dos candidatos que sao EXATAMENTE o mesmo produto de referencia - mesmo modelo/variacao, nao apenas parecido] }. Se nenhum for o mesmo produto, responda { "matches": [] }.'
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "AutomaTruth - Validacao de concorrentes"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Responda somente JSON valido, curto, sem markdown." },
          { role: "user", content: prompt }
        ],
        temperature: 0,
        max_tokens: 150
      }),
      signal: controller.signal
    });
    if (!response.ok) return [];
    const raw = await response.json();
    const content = String(raw.choices?.[0]?.message?.content ?? "");
    const cleaned = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    const indices: unknown[] = Array.isArray(parsed.matches) ? parsed.matches : [];
    return indices
      .map((n) => withId[Number(n) - 1])
      .filter((c): c is CatalogCandidate => Boolean(c));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/pricing-catalog-validation.test.ts`
Expected: PASS (9 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/pricing-catalog-validation.ts tests/pricing-catalog-validation.test.ts
git commit -m "feat(precificacao): validacao de candidatos de catalogo por IA"
```

---

## Task 4: `lib/pricing-engine.ts` — escada de prioridade na descoberta de concorrentes

**Files:**
- Modify: `lib/pricing-engine.ts`
- Test: `tests/pricing-engine-catalog-resolution.test.ts`

**Interfaces:**
- Consumes: `resolveCompetitorSource` (Task 2), `validateCatalogCandidates` (Task 3), `meliFetch` (`lib/meli-client.ts`, já importado no arquivo).
- Produces: `calculatePricingForRow(row, webhookUrl, productReviewId?)` com um 3º parâmetro opcional (retrocompatível — chamadas existentes sem esse parâmetro continuam funcionando idênticas). Exporta também `resolveCatalogProducts` para teste direto.

**Nota de implementação:** este arquivo já é grande (843 linhas) e não deve ser reestruturado além do necessário para esta task — só adicionar as funções novas e trocar uma linha na função principal.

- [ ] **Step 1: Escrever os testes de `resolveCatalogProducts`**

Criar `tests/pricing-engine-catalog-resolution.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

const { resolveCompetitorSource } = vi.hoisted(() => ({ resolveCompetitorSource: vi.fn() }));
vi.mock("@/lib/pricing-competitor-source", () => ({ resolveCompetitorSource }));

const { validateCatalogCandidates } = vi.hoisted(() => ({ validateCatalogCandidates: vi.fn() }));
vi.mock("@/lib/pricing-catalog-validation", () => ({ validateCatalogCandidates }));

const { meliFetch, meliFetchCached, getMlConnectionStatus } = vi.hoisted(() => ({
  meliFetch: vi.fn(),
  meliFetchCached: vi.fn(),
  getMlConnectionStatus: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ meliFetch, meliFetchCached, getMlConnectionStatus }));

import { resolveCatalogProducts } from "@/lib/pricing-engine";

beforeEach(() => {
  resolveCompetitorSource.mockReset();
  validateCatalogCandidates.mockReset();
  meliFetch.mockReset();
});

describe("resolveCatalogProducts", () => {
  it("sem productReviewId: retorna os candidatos ranqueados sem mudanca (fluxo avulso intacto)", async () => {
    const ranked = [{ id: "A", name: "A" }];
    const result = await resolveCatalogProducts({ productName: "X", rankedCandidates: ranked });
    expect(result).toBe(ranked);
    expect(resolveCompetitorSource).not.toHaveBeenCalled();
  });

  it("vinculo confirmado com catalogProductId: usa direto, pula validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "MLB1", title: "Produto confirmado", skipAiValidation: true });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [{ id: "OUTRO", name: "Outro" }] });
    expect(result).toEqual([{ id: "MLB1", name: "Produto confirmado", __pricingMatchStrict: true }]);
    expect(validateCatalogCandidates).not.toHaveBeenCalled();
  });

  it("vinculo confirmado so com mlItemId: resolve o catalog_product_id via GET /items/{id}", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", title: "Fallback", skipAiValidation: true });
    meliFetch.mockResolvedValue({ ok: true, status: 200, body: { catalog_product_id: "MLB2", title: "Titulo do item" } });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [] });
    expect(meliFetch).toHaveBeenCalledWith("/items/MLB999");
    expect(result).toEqual([{ id: "MLB2", name: "Titulo do item", __pricingMatchStrict: true }]);
  });

  it("vinculo confirmado quebrado (item nao existe mais no ML): retorna vazio, nao cai pra busca normal", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", skipAiValidation: true });
    meliFetch.mockResolvedValue({ ok: false, status: 404, body: {} });
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: [{ id: "A", name: "A" }] });
    expect(result).toEqual([]);
    expect(validateCatalogCandidates).not.toHaveBeenCalled();
  });

  it("vinculo fraco: semeia o candidato e passa TODOS (semente + ranqueados) pela validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "MLB3", title: "Semente fraca", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([{ id: "MLB3", name: "Semente fraca" }]);
    const ranked = [{ id: "A", name: "A" }];
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", brand: "Marca", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", "Marca", [{ id: "MLB3", name: "Semente fraca" }, { id: "A", name: "A" }]);
    expect(result).toEqual([{ id: "MLB3", name: "Semente fraca" }]);
  });

  it("sem vinculo algum: passa so os candidatos ranqueados pela validacao por IA", async () => {
    resolveCompetitorSource.mockResolvedValue(null);
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "A" }, { id: "B", name: "B" }];
    const result = await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, ranked);
    expect(result).toEqual([]);
  });

  it("dedupe: candidato semente com mesmo id de um ja ranqueado nao duplica (semente ganha)", async () => {
    resolveCompetitorSource.mockResolvedValue({ catalogProductId: "A", title: "Semente", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "Ranqueado" }];
    await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, [{ id: "A", name: "Semente" }]);
  });

  it("vinculo fraco sem catalogProductId (so mlItemId, ex: manual_source): nao semeia, so valida os ranqueados", async () => {
    resolveCompetitorSource.mockResolvedValue({ mlItemId: "MLB999", skipAiValidation: false });
    validateCatalogCandidates.mockResolvedValue([]);
    const ranked = [{ id: "A", name: "A" }];
    await resolveCatalogProducts({ productReviewId: "pr1", productName: "X", rankedCandidates: ranked });
    expect(validateCatalogCandidates).toHaveBeenCalledWith("X", undefined, ranked);
    expect(meliFetch).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts`
Expected: FAIL — `resolveCatalogProducts` não é exportado por `@/lib/pricing-engine` ainda.

- [ ] **Step 3: Implementar**

Em `lib/pricing-engine.ts`, adicionar os imports no topo (junto aos existentes):

```typescript
import { resolveCompetitorSource, type LinkedCompetitorSource } from "@/lib/pricing-competitor-source";
import { validateCatalogCandidates, type CatalogCandidate } from "@/lib/pricing-catalog-validation";
```

Trocar a linha (dentro de `calculatePricingForRow`, onde `catalogProducts` é montado — era a linha 122 no arquivo original):

```typescript
  const catalogProducts = rankCatalogProducts(normalized.productName, category?.domain_id, lookupResponses, normalized.brand).slice(0, 3);
```

por:

```typescript
  const rankedCandidates = rankCatalogProducts(normalized.productName, category?.domain_id, lookupResponses, normalized.brand).slice(0, 3);
  const catalogProducts = await resolveCatalogProducts({
    productReviewId,
    productName: normalized.productName,
    brand: normalized.brand,
    rankedCandidates
  });
```

Mudar a assinatura da função (era `export async function calculatePricingForRow(row: PricingInputRow, webhookUrl: string | null): Promise<PricingCalculationResult> {`):

```typescript
export async function calculatePricingForRow(row: PricingInputRow, webhookUrl: string | null, productReviewId?: string): Promise<PricingCalculationResult> {
```

Adicionar as funções novas (perto de `rankCatalogProducts`, depois dela):

```typescript
// Decide a fonte de candidatos de catalogo usada pra buscar concorrentes:
// 1. Sem productReviewId (fluxo avulso) -> comportamento atual, sem mudanca.
// 2. Vinculo ja CONFIRMADO na curadoria -> usa direto, pula a validacao por IA.
//    Se o vinculo estiver quebrado (item removido do ML), retorna vazio - NAO
//    cai pra busca heuristica (o vinculo confirmado e a fonte de verdade).
// 3. Vinculo fraco ou nenhum vinculo -> candidatos ranqueados (+ a semente do
//    vinculo fraco, se houver) passam pela validacao por IA antes de virarem
//    fonte de concorrentes.
export async function resolveCatalogProducts(params: {
  productReviewId?: string;
  productName: string;
  brand?: string;
  rankedCandidates: CatalogCandidate[];
}): Promise<CatalogCandidate[]> {
  if (!params.productReviewId) return params.rankedCandidates;

  const source = await resolveCompetitorSource(params.productReviewId);

  if (source?.skipAiValidation) {
    const confirmed = await resolveConfirmedCatalogEntry(source);
    return confirmed ? [confirmed] : [];
  }

  const seed = source ? candidateFromLinkedSource(source) : null;
  const candidates = dedupeCandidatesById(seed ? [seed, ...params.rankedCandidates] : params.rankedCandidates);
  return validateCatalogCandidates(params.productName, params.brand, candidates);
}

async function resolveConfirmedCatalogEntry(source: LinkedCompetitorSource): Promise<CatalogCandidate | null> {
  if (source.catalogProductId) {
    return { id: source.catalogProductId, name: source.title, __pricingMatchStrict: true };
  }
  if (!source.mlItemId) return null;
  const res = await meliFetch<{ catalog_product_id?: string; title?: string }>(`/items/${source.mlItemId}`);
  if (!res.ok || !res.body?.catalog_product_id) return null;
  return { id: res.body.catalog_product_id, name: res.body.title || source.title, __pricingMatchStrict: true };
}

function candidateFromLinkedSource(source: LinkedCompetitorSource): CatalogCandidate | null {
  if (!source.catalogProductId) return null;
  return { id: source.catalogProductId, name: source.title };
}

function dedupeCandidatesById(candidates: CatalogCandidate[]): CatalogCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const id = c.id || c.catalog_product_id;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts`
Expected: PASS (8 testes).

- [ ] **Step 5: Rodar a suíte inteira (garantir zero regressão)**

Run: `npm test`
Expected: PASS em todos os arquivos.

- [ ] **Step 6: Commit**

```bash
git add lib/pricing-engine.ts tests/pricing-engine-catalog-resolution.test.ts
git commit -m "feat(precificacao): escada de prioridade de vinculo + validacao por IA na busca de concorrentes"
```

---

## Task 5: `app/api/projects/[id]/generate-ml-prices/route.ts` — cria PricingRun/PricingProductResult/PricingCompetitor

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Test: `tests/generate-ml-prices-route.test.ts`

**Interfaces:**
- Consumes: `calculatePricingForRow(row, webhookUrl, productReviewId?)` (Task 4, chamado com `webhookUrl = null` e o `productReviewId` do produto).
- Produces: `POST /api/projects/[id]/generate-ml-prices` continua devolvendo `{ ok, total, priced, skipped, failed }` (contrato existente, consumido por `MlPricingPanel.tsx` sem mudança) + `runId` novo no corpo.

- [ ] **Step 1: Escrever os testes**

Criar `tests/generate-ml-prices-route.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn(() => true) }));

const { findUnique, findMany, pricingRunCreate, pricingRunUpdate, pricingProductResultCreate, productReviewUpdate } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  productReviewUpdate: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique },
    productReview: { findMany, update: productReviewUpdate },
    pricingRun: { create: pricingRunCreate, update: pricingRunUpdate },
    pricingProductResult: { create: pricingProductResultCreate }
  }
}));

const { calculatePricingForRow } = vi.hoisted(() => ({ calculatePricingForRow: vi.fn() }));
vi.mock("@/lib/pricing-engine", () => ({ calculatePricingForRow }));

import { POST } from "@/app/api/projects/[id]/generate-ml-prices/route";
import { getSessionUser } from "@/lib/session";

const usuario = { id: "u1", role: "operador", email: "op@exemplo" };
const projeto = { id: "proj1", ownerId: "u1", name: "Projeto X" };
const produto = {
  id: "pr1",
  sku: "SKU1",
  gtin: null,
  originalName: "Produto 1",
  price: 100,
  rawSpreadsheetData: JSON.stringify({ Custo: 50 }),
  candidates: []
};

const resultadoOk = {
  sku: "SKU1", productName: "Produto 1", cost: 50, currentPrice: 100, suggestedPrice: 120,
  competitorAverage: 110, competitorMin: 100, competitorMax: 130, competitorCount: 1,
  marketplaceFeePercent: 12, marketplaceFeeAmount: 14, fixedFeeAmount: 5, shippingCostAmount: 20,
  taxPercent: 0, extraFixedFee: 0, extraPercent: 0, desiredMarginPercent: 20,
  differenceAmount: 10, differencePercent: 9, competitivenessStatus: "Acima do mercado",
  listingTypeId: "gold_special", rawInput: "{}", rawMarketplaceFee: null,
  competitors: [{ mlItemId: "MLB1", price: 110, isValidForPricing: true }], status: "ok"
};

function req(body: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/projects/proj1/generate-ml-prices", { method: "POST", body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  findUnique.mockReset();
  findMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  productReviewUpdate.mockReset();
  calculatePricingForRow.mockReset();
});

describe("POST /api/projects/[id]/generate-ml-prices", () => {
  it("nao autenticado: 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const res = await POST(req(), { params: Promise.resolve({ id: "proj1" }) });
    expect(res.status).toBe(401);
  });

  it("cria um PricingRun com projectId e userId preenchidos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({ marginPercent: 20 }), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(pricingRunCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ projectId: "proj1", userId: "u1", status: "processing" })
    }));
    expect(calculatePricingForRow).toHaveBeenCalledWith(expect.any(Object), null, "pr1");
    expect(data).toMatchObject({ ok: true, priced: 1, skipped: 0, failed: 0, runId: "run1" });
  });

  it("grava PricingProductResult com productReviewId e competitors, e espelha os agregados no ProductReview", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });

    expect(pricingProductResultCreate.mock.calls[0][0].data).toMatchObject({
      pricingRunId: "run1",
      productReviewId: "pr1",
      suggestedPrice: 120,
      competitors: { create: [expect.objectContaining({ mlItemId: "MLB1", price: 110 })] }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: { mlSuggestedPrice: 120, mlCompetitorAverage: 110, mlShippingCost: 20, mlFeePercent: 12, mlPricedAt: expect.any(Date) }
    });
  });

  it("produto sem custo valido e pulado (skipped), sem chamar calculatePricingForRow", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([{ ...produto, rawSpreadsheetData: JSON.stringify({}) }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingRunUpdate.mockResolvedValue({});

    const res = await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(calculatePricingForRow).not.toHaveBeenCalled();
    expect(data).toMatchObject({ ok: true, skipped: 1, priced: 0, failed: 0 });
  });

  it("finaliza a rodada como completed_with_errors quando ha falha, e completed quando nao ha", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockRejectedValue(new Error("falha ML"));
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({}), { params: Promise.resolve({ id: "proj1" }) });

    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: { status: "completed_with_errors", okRows: 0, errorRows: 1 }
    });
  });

  it("projeto nao encontrado ou sem acesso: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(null);
    const res = await POST(req(), { params: Promise.resolve({ id: "proj1" }) });
    expect(res.status).toBe(404);
    expect(pricingRunCreate).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: FAIL — a rota ainda não cria `PricingRun`/`PricingProductResult` nem chama `calculatePricingForRow` com o 3º argumento.

- [ ] **Step 3: Reescrever a rota**

Substituir todo o conteúdo de `app/api/projects/[id]/generate-ml-prices/route.ts`:

```typescript
import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { parseWeightKg } from "@/lib/ml-market";
import { calculatePricingForRow } from "@/lib/pricing-engine";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

function readCost(raw: Record<string, unknown>): number | null {
  return parseBrazilianNumber(
    (raw.Custo ?? raw.custo ?? raw["Custo (R$)"] ?? raw["Custo do produto"] ?? raw["Preço de Custo"] ?? raw["Preco de Custo"]) as any
  );
}

// Roda o engine de precificacao em TODOS os produtos do projeto que tenham custo,
// usando peso/dados da planilha de curadoria. Cria uma PricingRun (visivel para
// quem tem acesso ao projeto, via projectId - nao so quem clicou) com um
// PricingProductResult + PricingCompetitor por produto, e espelha os agregados
// de volta no ProductReview (mantem o contrato do CSV/paineis existentes).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const config = await request.json().catch(() => ({}));
  const marginPercent = Number(config.marginPercent) || 20;
  const taxPercent = Number(config.taxPercent) || 0;
  const reputation = String(config.reputation || "verde");
  const listingType = String(config.listingType || "Classico");

  // Produtos do projeto (sem variacoes - precifica o pai; sem proibidos).
  const products = await prisma.productReview.findMany({
    where: { projectId: id, relationType: { not: "variation" }, status: { not: "prohibited" } },
    include: { candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: 1 } }
  });

  const run = await prisma.pricingRun.create({
    data: { name: `Projeto ${project.name}`, userId: user.id, projectId: id, totalRows: products.length, status: "processing" }
  });

  let priced = 0;
  let skipped = 0;
  let failed = 0;

  // Concorrencia limitada (o engine faz varias chamadas ML por produto).
  const CHUNK = 4;
  for (let start = 0; start < products.length; start += CHUNK) {
    const slice = products.slice(start, start + CHUNK);
    await Promise.all(
      slice.map(async (product) => {
        const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
        const cost = readCost(raw);
        if (cost == null || cost <= 0) {
          skipped++;
          return;
        }
        const weightKg = parseWeightKg(raw.PesoBruto ?? raw.PesoLiquido ?? raw.Peso);
        const categoryId = product.candidates[0]?.categoryId ?? "";
        const row: Record<string, unknown> = {
          "Nome do Produto": product.originalName,
          "Código SKU": product.sku ?? "",
          GTIN: product.gtin ?? "",
          Custo: cost,
          "Preço Atual": product.price ?? "",
          "Peso (g)": weightKg != null ? Math.round(weightKg * 1000) : (config.defaultWeightG ?? ""),
          "Margem desejada %": marginPercent,
          "Imposto %": taxPercent,
          "Reputação vendedor": reputation,
          "Tipo de Anúncio": listingType,
          "Categoria ML": categoryId
        };
        try {
          const result = await calculatePricingForRow(row, null, product.id);
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: run.id,
              productReviewId: product.id,
              sku: result.sku,
              productName: result.productName,
              categoryId: result.categoryId,
              categoryName: result.categoryName,
              catalogProductId: result.catalogProductId,
              cost: result.cost,
              currentPrice: result.currentPrice,
              suggestedPrice: result.suggestedPrice,
              competitorAverage: result.competitorAverage,
              competitorMin: result.competitorMin,
              competitorMax: result.competitorMax,
              competitorCount: result.competitorCount,
              marketplaceFeePercent: result.marketplaceFeePercent,
              marketplaceFeeAmount: result.marketplaceFeeAmount,
              fixedFeeAmount: result.fixedFeeAmount,
              shippingCostAmount: result.shippingCostAmount,
              taxPercent: result.taxPercent,
              extraFixedFee: result.extraFixedFee,
              extraPercent: result.extraPercent,
              desiredMarginPercent: result.desiredMarginPercent,
              differenceAmount: result.differenceAmount,
              differencePercent: result.differencePercent,
              competitivenessStatus: result.competitivenessStatus,
              listingTypeId: result.listingTypeId,
              rawInput: result.rawInput,
              rawMarketplaceFee: result.rawMarketplaceFee,
              error: result.error,
              status: result.status,
              competitors: {
                create: result.competitors.map((competitor) => ({
                  mlItemId: competitor.mlItemId,
                  sellerId: competitor.sellerId,
                  title: competitor.title,
                  price: competitor.price,
                  permalink: competitor.permalink,
                  imageUrl: competitor.imageUrl,
                  freeShipping: Boolean(competitor.freeShipping),
                  listingTypeId: competitor.listingTypeId,
                  isValidForPricing: competitor.isValidForPricing !== false,
                  reviewStatus: competitor.reviewStatus || "pending",
                  suspectReason: competitor.suspectReason,
                  rawData: competitor.rawData
                }))
              }
            }
          });
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              mlSuggestedPrice: result.suggestedPrice,
              mlCompetitorAverage: result.competitorAverage,
              mlShippingCost: result.shippingCostAmount ?? null,
              mlFeePercent: result.marketplaceFeePercent,
              mlPricedAt: new Date()
            }
          });
          if (result.suggestedPrice != null) priced++;
          else failed++;
        } catch {
          failed++;
        }
      })
    );
  }

  await prisma.pricingRun.update({
    where: { id: run.id },
    data: { status: failed > 0 ? "completed_with_errors" : "completed", okRows: priced, errorRows: failed }
  });

  return NextResponse.json({ ok: true, total: products.length, priced, skipped, failed, runId: run.id });
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: PASS (6 testes).

- [ ] **Step 5: Rodar a suíte inteira**

Run: `npm test`
Expected: PASS em todos os arquivos.

- [ ] **Step 6: Commit**

```bash
git add app/api/projects/\[id\]/generate-ml-prices/route.ts tests/generate-ml-prices-route.test.ts
git commit -m "feat(precificacao): Gerar precos ML cria PricingRun/PricingProductResult/PricingCompetitor"
```

---

## Task 6: `app/precificacao/page.tsx` — última rodada do projeto (revisão de concorrentes)

**Files:**
- Modify: `app/precificacao/page.tsx`

**Interfaces:**
- Consumes: `PricingRun.projectId` (Task 1), estrutura de `PricingProductResult`/`PricingCompetitor` inalterada (mesmos componentes `PricingResultCard`/`PricingCompetitorReview` continuam funcionando sem mudança, já que o shape dos dados não muda).

Não precisa de nova rota nem novo link de navegação: a página `/precificacao` já é acessível pelo item "Precificação" do menu lateral do projeto (visto em `app/*/page.tsx` de outras telas do app), e já mostra `MlPricingPanel` quando há um projeto selecionado. Só a consulta da "Última rodada" muda para ser ciente do projeto.

- [ ] **Step 1: Editar a consulta da última rodada**

Em `app/precificacao/page.tsx`, trocar:

```typescript
  // Precificacao e global, mas cada usuario ve apenas as proprias rodadas
  // (admin ve a mais recente de qualquer usuario).
  const latestRun = await prisma.pricingRun.findFirst({
    where: isAdmin(user) ? {} : { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      results: {
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        include: { competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 } }
      }
    }
  });
```

por:

```typescript
  // Com um projeto aberto, mostra a ultima rodada DESSE PROJETO (visivel pra
  // qualquer um com acesso a ele, nao so quem clicou "Gerar precos ML" -
  // getCurrentProject ja valida o acesso). Sem projeto aberto, mantem o
  // comportamento global de antes: cada usuario ve so as proprias rodadas
  // avulsas (admin ve a mais recente de qualquer usuario).
  const latestRun = await prisma.pricingRun.findFirst({
    where: currentProject ? { projectId: currentProject.id } : (isAdmin(user) ? {} : { userId: user.id }),
    orderBy: { createdAt: "desc" },
    include: {
      results: {
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        include: { competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 } }
      }
    }
  });
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit -p . 2>&1 | grep -i "precificacao/page" || echo "sem erros novos"`
Expected: `sem erros novos`.

- [ ] **Step 3: Testar manualmente no navegador**

Run: `npm run dev` (background) e, com um projeto Bling aberto que tenha produtos com custo:
1. Abrir `/precificacao` — deve mostrar o painel "Gerar preços ML" e (se já houver rodada anterior do projeto) os resultados dela em vez de rodadas avulsas de outros usuários.
2. Clicar "Gerar preços ML" — aguardar a mensagem de conclusão.
3. Recarregar `/precificacao` (ou aguardar o `router.refresh()` automático) — confirmar que os cards de resultado (`PricingResultCard`) aparecem, um por produto, com a barra de concorrentes.
4. Expandir um card e abrir a revisão de concorrentes (`PricingCompetitorReview`) — confirmar que aprovar/rejeitar concorrentes funciona (chama `/api/pricing/competitors/review` normalmente, sem mudança nesse endpoint).
5. Trocar de projeto (ou fechar o projeto atual) — confirmar que a tela volta a mostrar as rodadas avulsas do próprio usuário (comportamento antigo), não as de outro projeto.

Encerrar o `npm run dev` ao final.

- [ ] **Step 4: Commit**

```bash
git add app/precificacao/page.tsx
git commit -m "feat(precificacao): pagina mostra a ultima rodada do projeto aberto"
```

---

## Task 7: Verificação final

**Files:** nenhum (task de checagem).

- [ ] **Step 1: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos PASS, incluindo os 4 arquivos de teste novos desta feature (`pricing-competitor-source.test.ts`, `pricing-catalog-validation.test.ts`, `pricing-engine-catalog-resolution.test.ts`, `generate-ml-prices-route.test.ts`).

- [ ] **Step 2: Confirmar a migration aplicada no banco**

Run: `npx prisma migrate status`
Expected: "Database schema is up to date!" (a migration `20260724180000_pricing_run_project_link` aparece como aplicada).

- [ ] **Step 3: Revisar o diff final**

Run: `git diff main --stat` (ajustar `main` se o trabalho não foi feito direto nela)
Expected: só os arquivos das Tasks 1-6 (schema, migration, `lib/pricing-competitor-source.ts`, `lib/pricing-catalog-validation.ts`, `lib/pricing-engine.ts`, `app/api/projects/[id]/generate-ml-prices/route.ts`, `app/precificacao/page.tsx`, os 4 arquivos de teste).
