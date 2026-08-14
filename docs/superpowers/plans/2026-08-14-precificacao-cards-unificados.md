# Precificação: lista única de cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir as duas visualizações de produto da tela `/precificacao` (tabela de custo no topo + lista "Decisões de preço" embaixo) por uma única lista de cards (foto + custo + checkbox), com geração de preço exigindo seleção manual, nos 3 marketplaces (Mercado Livre, Shopee, TikTok Shop).

**Architecture:** Backend: as 3 rotas de geração passam a exigir `productReviewIds` no body e filtram a query por eles; a página passa a resolver "última decisão de preço por produto" (não mais "resultados da última rodada"). Frontend: `ManualPriceGrid` e as 3 tabelas de decisão (`PricingWorkspace`, `ShopeePricingTable`, `TikTokPricingTable`) são fundidas dentro de cada painel de marketplace (`MlPricingPanel`, `ShopeePricingPanel`, `TikTokPricingPanel`), que passam a renderizar uma lista única de cards usando um shell presentacional compartilhado (`PricingCardShell`). Um `Set<string>` de `productReviewId` por painel serve dois propósitos conforme o estado do card: selecionar para gerar/regerar preço (aguardando ou decidido-não-aprovado) ou selecionar para envio em lote ao Bling (decidido-aprovado).

**Tech Stack:** Next.js App Router, Prisma/Postgres, React (client components), Vitest.

## Global Constraints

- pt-BR em toda UI/mensagem de erro/comentário (CLAUDE.md).
- Cores só via CSS custom properties de `app/globals.css` (`--ink`, `--muted`, `--panel`, `--line`, etc.), aplicadas com `style={{}}` inline — nunca classe Tailwind de cor hardcoded.
- Rotas de API devolvem `NextResponse.json({ ok, ..., error? })` com status HTTP condizente.
- Não usar dado técnico do Mercado Livre antes de decisão humana confirmada (regra de produto já respeitada pelo fluxo de aprovação existente — este plano não altera isso).
- Sem infraestrutura de teste de componente `.tsx` dedicado neste repo além do padrão pontual já usado em `pricing-decision-table-component.test.ts` (happy-dom + `react-dom/client`) — reserve isso só pra lógica de interação genuinamente nova e arriscada; não é obrigatório pra cada componente novo.
- Cada tarefa termina com `npx vitest run <arquivos afetados>` verde e, na última tarefa, `npx tsc --noEmit` limpo.

---

## Decisão de escopo não coberta explicitamente na spec

A spec (`docs/superpowers/specs/2026-08-14-precificacao-cards-unificados-design.md`) pede a aba "Aguardando" "ao lado de Todos/Pendentes/Alertas/Aprovados" sem dizer se isso vale pros 3 marketplaces igual. Hoje só o ML tem essas 4 abas — Shopee/TikTok não têm filtro nenhum. Pra respeitar "não igualar recursos entre marketplaces" (confirmado com o usuário no brainstorming), este plano mantém essa diferença: ML ganha as 5 abas (Aguardando + as 4 que já tinha); Shopee e TikTok ganham só 2 (Aguardando/Todos), sem Pendentes/Alertas/Aprovados — ver Tarefas 5-7.

## Mapa de arquivos

**Novos:**
- `lib/pricing-cards.ts` — merge puro "aguardando vs decidido" + parser de custo.
- `tests/pricing-cards.test.ts`
- `components/pricing/PricingCardShell.tsx` — shell presentacional (grid + card com checkbox/foto/nome/SKU).

**Modificados:**
- `lib/manual-pricing.ts` — novo helper `readProductReviewIds`.
- `app/api/projects/[id]/generate-ml-prices/route.ts`
- `app/api/projects/[id]/generate-shopee-prices/route.ts`
- `app/api/projects/[id]/generate-tiktok-prices/route.ts`
- `tests/generate-ml-prices-route.test.ts`, `tests/generate-shopee-prices-route.test.ts`, `tests/generate-tiktok-prices-route.test.ts`
- `app/precificacao/page.tsx`
- `tests/pricing-page-competitor-query.test.ts`
- `components/pricing/PricingWorkspace.tsx` — vira módulo só de tipos/helpers (perde o componente React `PricingWorkspace`).
- `components/MlPricingPanel.tsx` — absorve a lista de cards ML.
- `components/ShopeePricingTable.tsx` — vira módulo só de tipos/helpers.
- `components/ShopeePricingPanel.tsx` — absorve a lista de cards Shopee.
- `components/TikTokPricingTable.tsx` — vira módulo só de tipos/helpers.
- `components/TikTokPricingPanel.tsx` — absorve a lista de cards TikTok.
- `tests/pricing-marketplace-ui.test.ts` — ajusta seletores/props pro novo formato.

**Removido (só ao final da Tarefa 7, depois que nenhum painel mais o usa):**
- `components/ManualPriceGrid.tsx`

---

### Task 1: Backend — geração exige seleção (`productReviewIds`) nas 3 rotas

**Files:**
- Modify: `lib/manual-pricing.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts:46-66`
- Modify: `app/api/projects/[id]/generate-shopee-prices/route.ts:19-30,64-90,257-273`
- Modify: `app/api/projects/[id]/generate-tiktok-prices/route.ts:19-30,various,216-232`
- Test: `tests/generate-ml-prices-route.test.ts`, `tests/generate-shopee-prices-route.test.ts`, `tests/generate-tiktok-prices-route.test.ts`

**Interfaces:**
- Produces: `readProductReviewIds(value: unknown): string[] | null` em `lib/manual-pricing.ts` — devolve `null` se `value` não for array não-vazio de strings.

- [ ] **Step 1: Adicionar `readProductReviewIds` em `lib/manual-pricing.ts`**

```ts
export function parseManualPrices(value: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!value || typeof value !== "object") return map;
  for (const [productId, price] of Object.entries(value as Record<string, unknown>)) {
    const parsed = Number(price);
    if (Number.isFinite(parsed) && parsed > 0) map.set(productId, parsed);
  }
  return map;
}

// Geracao de preco sempre exige selecao manual do operador - sem isso a
// rota processava implicitamente TODOS os produtos elegiveis do projeto.
export function readProductReviewIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = value.filter((item): item is string => typeof item === "string" && item.length > 0);
  return ids.length > 0 ? ids : null;
}
```

- [ ] **Step 2: Atualizar o helper `req()` do teste ML pra sempre incluir `productReviewIds` por padrão**

Em `tests/generate-ml-prices-route.test.ts`, troque a função `req` (linhas 99-101):

```ts
function req(body: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/projects/proj1/generate-ml-prices", {
    method: "POST",
    body: JSON.stringify({ productReviewIds: ["pr1"], ...body })
  });
}
```

Isso mantém todo teste existente passando sem editar cada `it(...)` individualmente — o mock de `findMany` já devolve dado fixo independente do filtro real enviado.

- [ ] **Step 3: Adicionar 2 testes novos em `tests/generate-ml-prices-route.test.ts`** (dentro do `describe("POST /api/projects/[id]/generate-ml-prices"`, perto do teste "projeto nao encontrado ou sem acesso: 404")

```ts
  it("sem productReviewIds retorna 400 sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);

    const res = await POST(req({ productReviewIds: undefined }), { params: Promise.resolve({ id: "proj1" }) });
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data).toMatchObject({ ok: false, error: "Selecione pelo menos um produto para gerar a precificação." });
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("filtra a busca de produtos pelos productReviewIds selecionados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(projeto);
    findMany.mockResolvedValue([produto]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    calculatePricingForRow.mockResolvedValue(resultadoOk);
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(req({ productReviewIds: ["pr1", "pr2"] }), { params: Promise.resolve({ id: "proj1" }) });
    await waitForRunCompletion();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["pr1", "pr2"] } })
    }));
  });
```

Repare que `req({ productReviewIds: undefined })` sobrescreve o default do helper (spread depois: `{ productReviewIds: ["pr1"], ...body }` — `body.productReviewIds === undefined` sobrescreve pra `undefined` mesmo).

- [ ] **Step 4: Rodar os testes ML e confirmar que falham nos 2 novos casos (rota ainda não valida nem filtra)**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: FAIL nos 2 testes novos ("sem productReviewIds..." e "filtra a busca...").

- [ ] **Step 5: Implementar a validação e o filtro em `generate-ml-prices/route.ts`**

Troque (linhas 46-66):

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

  // Produtos do projeto (sem variacoes - precifica o pai; sem proibidos).
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      status: { not: "prohibited" }
    },
```

por:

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
  const productReviewIds = readProductReviewIds(config.productReviewIds);
  if (!productReviewIds) {
    return NextResponse.json(
      { ok: false, error: "Selecione pelo menos um produto para gerar a precificação." },
      { status: 400 }
    );
  }

  // Produtos do projeto (sem variacoes - precifica o pai; sem proibidos) -
  // sempre restrito aos produtos marcados na tela, nunca "todos" implicito.
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      id: { in: productReviewIds },
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      status: { not: "prohibited" }
    },
```

E adicione o import (perto de `import { parseManualPrices } from "@/lib/manual-pricing";`):

```ts
import { parseManualPrices, readProductReviewIds } from "@/lib/manual-pricing";
```

- [ ] **Step 6: Rodar os testes ML e confirmar que passam**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts`
Expected: PASS (todos, incluindo os pré-existentes).

- [ ] **Step 7: Repetir o mesmo padrão pra Shopee — atualizar `tests/generate-shopee-prices-route.test.ts`**

Troque a função `request` (linhas 66-71):

```ts
function request(body: Record<string, unknown> = {}) {
  return new Request(
    "http://localhost/api/projects/proj1/generate-shopee-prices",
    { method: "POST", body: JSON.stringify({ productReviewIds: ["parent1"], ...body }) }
  );
}
```

Adicione, dentro de `describe("POST /api/projects/[id]/generate-shopee-prices"`, perto do teste "rejeita parametros financeiros invalidos sem criar rodada":

```ts
  it("sem productReviewIds retorna 400 sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);

    const response = await request2Helper({ productReviewIds: undefined });

    expect(response.status).toBe(400);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();

    async function request2Helper(body: Record<string, unknown>) {
      return POST(request(body), { params: Promise.resolve({ id: "proj1" }) });
    }
  });

  it("filtra a busca de produtos pelos productReviewIds selecionados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue(null);
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(request({ marginPercent: 20, taxPercent: 0, productReviewIds: ["parent1", "parent2"] }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(productFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["parent1", "parent2"] } })
    }));
  });
```

(Simplifique o primeiro teste removendo o helper aninhado se preferir — o essencial é chamar `POST(request({ productReviewIds: undefined }), ...)` e checar `response.status === 400`.)

- [ ] **Step 8: Rodar e confirmar falha (rota Shopee ainda não valida)**

Run: `npx vitest run tests/generate-shopee-prices-route.test.ts`
Expected: FAIL nos 2 testes novos.

- [ ] **Step 9: Implementar em `generate-shopee-prices/route.ts`**

Adicione ao tipo `GenerateShopeeBody` (linhas 21-27) o campo `productReviewIds: string[];`.

Troque a função `parseBody` (linhas 64-90):

```ts
function parseBody(value: unknown): GenerateShopeeBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const mode = body.mode === "manual" ? "manual" : "margin";
  const marginPercent = mode === "manual" ? 0 : readNonNegativeNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);
  const productReviewIds = readProductReviewIds(body.productReviewIds);

  if (
    marginPercent == null ||
    taxPercent == null ||
    extraPercent === null ||
    extraFixedFee === null ||
    !productReviewIds
  ) {
    return null;
  }

  return {
    mode,
    marginPercent,
    taxPercent,
    manualPrices: parseManualPrices(body.manualPrices),
    productReviewIds,
    ...(extraPercent === undefined ? {} : { extraPercent }),
    ...(extraFixedFee === undefined ? {} : { extraFixedFee })
  };
}
```

Adicione o import `readProductReviewIds` (perto de `import { parseManualPrices } from "@/lib/manual-pricing";`):

```ts
import { parseManualPrices, readProductReviewIds } from "@/lib/manual-pricing";
```

Troque a query de produtos (linhas 257-273), adicionando `id: { in: body.productReviewIds }`:

```ts
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      id: { in: body.productReviewIds },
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
```

- [ ] **Step 10: Rodar e confirmar que passam**

Run: `npx vitest run tests/generate-shopee-prices-route.test.ts`
Expected: PASS (todos).

- [ ] **Step 11: Repetir para TikTok — atualizar `tests/generate-tiktok-prices-route.test.ts`**

Mesma transformação do Step 7, adaptada: troque a função `request` (linha 63) pra incluir `productReviewIds: ["parent1"]` por padrão, e adicione os 2 testes equivalentes (400 sem seleção; filtro aplicado com `productFindMany`/nome do mock correspondente deste arquivo — confira o nome exato do mock de `findMany` no topo do arquivo antes de escrever a asserção, seguindo o mesmo padrão do Step 7).

- [ ] **Step 12: Rodar, confirmar falha, implementar em `generate-tiktok-prices/route.ts`**

Mesma transformação do Step 9: adicionar `productReviewIds: string[]` ao tipo `GenerateTikTokBody`, adicionar `readProductReviewIds` na `parseBody` (linhas 64-90, estrutura idêntica à do Shopee) exigindo-o no `if` de invalidação, importar `readProductReviewIds` de `@/lib/manual-pricing`, e adicionar `id: { in: body.productReviewIds }` na query de produtos (linhas 216-232).

- [ ] **Step 13: Rodar as 3 suítes juntas e confirmar tudo verde**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/generate-shopee-prices-route.test.ts tests/generate-tiktok-prices-route.test.ts`
Expected: PASS.

- [ ] **Step 14: Commit**

```bash
git add lib/manual-pricing.ts app/api/projects/\[id\]/generate-ml-prices/route.ts app/api/projects/\[id\]/generate-shopee-prices/route.ts app/api/projects/\[id\]/generate-tiktok-prices/route.ts tests/generate-ml-prices-route.test.ts tests/generate-shopee-prices-route.test.ts tests/generate-tiktok-prices-route.test.ts
git commit -m "feat(pricing): exige selecao manual de produtos pra gerar precificacao"
```

---

### Task 2: Backend — "última decisão por produto" em `app/precificacao/page.tsx`

**Files:**
- Modify: `app/precificacao/page.tsx`
- Test: `tests/pricing-page-competitor-query.test.ts`

**Interfaces:**
- Consumes: nenhuma interface nova de outra tarefa (Prisma direto).
- Produces: `mlDecidedResults: PricingWorkspaceResult[]`, `shopeeDecidedResults`, `tiktokDecidedResults` (arrays do resultado de `prisma.pricingProductResult.findMany` com `distinct: ["productReviewId"]`), e `manualPricingProducts` agora incluindo `thumbnail: string | null` — consumidos pelas Tarefas 5-7.

- [ ] **Step 1: Adicionar teste em `tests/pricing-page-competitor-query.test.ts` confirmando a nova query "última decisão por produto"**

Adicione ao mock de prisma no topo do arquivo (linhas 15-33) um novo hoisted mock `pricingProductResultFindMany`:

```ts
const {
  pricingRunFindFirst,
  productReviewFindMany,
  productReviewGroupBy,
  pricingProductResultFindMany
} = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewGroupBy: vi.fn(),
  pricingProductResultFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: {
      findMany: productReviewFindMany,
      groupBy: productReviewGroupBy
    },
    pricingProductResult: { findMany: pricingProductResultFindMany }
  }
}));
```

E no `beforeEach` (linha 56-58), adicione:

```ts
  pricingProductResultFindMany.mockResolvedValue([]);
```

Adicione um novo teste dentro do `describe`:

```ts
  it("busca a ultima decisao por produto com distinct, restrita ao projeto e marketplace atuais", async () => {
    productReviewFindMany.mockResolvedValueOnce([{
      id: "review-1",
      sku: "SKU-1",
      originalName: "Produto",
      price: 79.9,
      rawSpreadsheetData: JSON.stringify({ Custo: 42.5 }),
      ownImages: null
    }]);

    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(pricingProductResultFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        productReviewId: { in: ["review-1"] },
        pricingRun: { projectId: "project-1", marketplace: "mercado_livre" }
      }),
      orderBy: { createdAt: "desc" },
      distinct: ["productReviewId"]
    }));
  });

  it("nao consulta pricingProductResult quando nao ha produto elegivel", async () => {
    productReviewFindMany.mockResolvedValueOnce([]);

    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(pricingProductResultFindMany).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Rodar e confirmar que falha (query ainda não existe)**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`
Expected: FAIL nos 2 testes novos.

- [ ] **Step 3: Implementar em `app/precificacao/page.tsx`**

Adicione `ownImages: true` ao `select` da query `pricingProducts` (linha 190-196):

```ts
        select: {
          id: true,
          sku: true,
          originalName: true,
          price: true,
          rawSpreadsheetData: true,
          ownImages: true
        }
```

Logo depois do bloco `const pricingProducts = ...` (após a linha 198), adicione a nova query:

```ts
  const eligibleProductIds = pricingProducts.map((product) => product.id);
  // "Ultima decisao por produto", nao "resultados da ultima rodada" - uma
  // rodada agora pode ser parcial (so os produtos selecionados na tela), e
  // o produto que nao entrou na rodada mais recente nao pode sumir da
  // exibicao. distinct+orderBy desc pega so o PricingProductResult mais
  // recente de cada productReviewId.
  const latestResultByProduct = eligibleProductIds.length > 0
    ? await prisma.pricingProductResult.findMany({
        where: {
          productReviewId: { in: eligibleProductIds },
          pricingRun: { projectId: currentProject!.id, marketplace }
        },
        orderBy: { createdAt: "desc" },
        distinct: ["productReviewId"],
        include: {
          competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 },
          scenarios: { orderBy: { listingTypeId: "asc" } },
          productReview: {
            select: {
              blingProductId: true,
              ownImages: true,
              marketplacePriceApprovals: {
                where: { marketplace },
                orderBy: { updatedAt: "desc" },
                take: 1,
                select: { id: true, status: true, approvedPriceCents: true }
              }
            }
          }
        }
      })
    : [];
```

Troque a construção de `manualPricingProducts` (linhas 206-212) pra incluir `thumbnail`:

```ts
  const manualPricingProducts = pricingProducts.map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.originalName,
    cost: readProductCost(fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {})),
    defaultPrice: suggestedPriceByProductReviewId.get(product.id) ?? product.price ?? null,
    thumbnail: fromJsonString<string[]>(product.ownImages, [])[0] ?? null
  }));
```

Depois de `const workspaceResults = results.map(...)` (linhas 217-222, que continua existindo pro resumo/defaults da rodada — não mexer), adicione os 3 arrays por marketplace derivados de `latestResultByProduct`:

```ts
  const mlDecidedResults = latestResultByProduct.map((result) => ({
    ...result,
    variationCount: result.sku ? variationCountByParentSku.get(result.sku) ?? 0 : 0
  })) as PricingWorkspaceResult[];
  const shopeeDecidedResults = latestResultByProduct as unknown as ShopeePricingTableResult[];
  const tiktokDecidedResults = latestResultByProduct as unknown as TikTokPricingTableResult[];
```

Adicione os imports de tipo correspondentes no topo do arquivo:

```ts
import type { PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import type { TikTokPricingTableResult } from "@/components/TikTokPricingTable";
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`
Expected: PASS.

*(A troca de props passadas pra `MlPricingPanel`/`ShopeePricingPanel`/`TikTokPricingPanel` e a remoção da renderização de `PricingWorkspace`/`ShopeePricingTable`/`TikTokPricingTable` acontecem nas Tarefas 5-7, quando esses componentes já aceitam as novas props — fazer isso aqui quebraria o build, já que os painéis ainda não sabem o que fazer com `decidedResults`.)*

- [ ] **Step 5: Rodar `npx tsc --noEmit` e confirmar que os únicos erros são "propriedade decidedResults não existe" nos 3 painéis (esperado — resolvido nas Tarefas 5-7)**

Run: `npx tsc --noEmit`
Expected: erros só em `MlPricingPanel`/`ShopeePricingPanel`/`TikTokPricingPanel` (props ainda não aceitas) — nenhum erro em `page.tsx` em si.

- [ ] **Step 6: Commit**

```bash
git add app/precificacao/page.tsx tests/pricing-page-competitor-query.test.ts
git commit -m "feat(pricing): resolve ultima decisao de preco por produto, nao mais por rodada"
```

---

### Task 3: `lib/pricing-cards.ts` — merge puro aguardando/decidido

**Files:**
- Create: `lib/pricing-cards.ts`
- Test: `tests/pricing-cards.test.ts`

**Interfaces:**
- Produces:
  - `type AguardandoCardProduct = { id: string; sku: string | null; name: string; cost: number | null; defaultPrice: number | null; thumbnail: string | null }`
  - `type PricingCardItem<TDecided> = { kind: "aguardando"; product: AguardandoCardProduct } | { kind: "decidido"; result: TDecided }`
  - `buildPricingCardItems<TDecided extends { productReviewId: string | null | undefined }>(products: AguardandoCardProduct[], decidedResults: TDecided[]): PricingCardItem<TDecided>[]`
  - `parseBrazilianCost(value: string): number | null`
- Consumed por: Tarefas 5, 6, 7 (painéis fundidos).

- [ ] **Step 1: Escrever o teste `tests/pricing-cards.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { buildPricingCardItems, parseBrazilianCost } from "@/lib/pricing-cards";

describe("buildPricingCardItems", () => {
  const products = [
    { id: "p1", sku: "SKU1", name: "Produto 1", cost: 10, defaultPrice: null, thumbnail: null },
    { id: "p2", sku: "SKU2", name: "Produto 2", cost: 20, defaultPrice: null, thumbnail: null }
  ];

  it("marca como aguardando quando nao ha resultado decidido pro produto", () => {
    const items = buildPricingCardItems(products, []);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "aguardando", product: products[1] }
    ]);
  });

  it("marca como decidido quando existe resultado com productReviewId casando", () => {
    const result = { id: "r1", productReviewId: "p2" };
    const items = buildPricingCardItems(products, [result]);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "decidido", result }
    ]);
  });

  it("ignora resultado sem productReviewId (produto continua aguardando)", () => {
    const result = { id: "r1", productReviewId: null };
    const items = buildPricingCardItems(products, [result]);
    expect(items).toEqual([
      { kind: "aguardando", product: products[0] },
      { kind: "aguardando", product: products[1] }
    ]);
  });

  it("assume que o chamador ja resolveu 'qual e o mais recente' - so faz o merge", () => {
    const antigo = { id: "r-antigo", productReviewId: "p1" };
    const recente = { id: "r-recente", productReviewId: "p1" };
    const items = buildPricingCardItems(products, [antigo, recente]);
    expect(items[0]).toEqual({ kind: "decidido", result: recente });
  });
});

describe("parseBrazilianCost", () => {
  it("converte formato brasileiro com virgula decimal", () => {
    expect(parseBrazilianCost("1.234,56")).toBe(1234.56);
  });

  it("aceita ponto decimal direto", () => {
    expect(parseBrazilianCost("42.5")).toBe(42.5);
  });

  it("retorna null pra texto vazio ou invalido", () => {
    expect(parseBrazilianCost("")).toBeNull();
    expect(parseBrazilianCost("abc")).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha (módulo não existe)**

Run: `npx vitest run tests/pricing-cards.test.ts`
Expected: FAIL com "Cannot find module '@/lib/pricing-cards'".

- [ ] **Step 3: Implementar `lib/pricing-cards.ts`**

```ts
export type AguardandoCardProduct = {
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
  thumbnail: string | null;
};

export type PricingCardItem<TDecided> =
  | { kind: "aguardando"; product: AguardandoCardProduct }
  | { kind: "decidido"; result: TDecided };

// Merge puro: pra cada produto elegivel do projeto, decide se ja tem uma
// decisao de preco (decidido) ou nao (aguardando). Quem resolve "qual e o
// resultado mais recente" e a query que monta decidedResults (distinct +
// orderBy desc) - aqui so faz o casamento 1:1 por productReviewId.
export function buildPricingCardItems<TDecided extends { productReviewId: string | null | undefined }>(
  products: AguardandoCardProduct[],
  decidedResults: TDecided[]
): PricingCardItem<TDecided>[] {
  const decidedByProductId = new Map(
    decidedResults
      .filter((result) => result.productReviewId)
      .map((result) => [result.productReviewId as string, result])
  );
  return products.map((product) => {
    const decided = decidedByProductId.get(product.id);
    return decided
      ? { kind: "decidido" as const, result: decided }
      : { kind: "aguardando" as const, product };
  });
}

export function parseBrazilianCost(value: string): number | null {
  const compact = value.trim().replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/pricing-cards.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/pricing-cards.ts tests/pricing-cards.test.ts
git commit -m "feat(pricing): funcao pura de merge aguardando/decidido pros cards"
```

---

### Task 4: `components/pricing/PricingCardShell.tsx` — shell presentacional compartilhado

**Files:**
- Create: `components/pricing/PricingCardShell.tsx`

**Interfaces:**
- Produces: `PricingCardGrid({ children })`, `PricingCardShell({ checked, onCheckboxClick, onToggle, checkboxLabel, thumbnail, title, subtitle, children })`.
- Consumed por: Tarefas 5, 6, 7.

Sem teste dedicado — componente puramente presentacional (sem lógica além de renderizar props), mesma decisão de specs anteriores deste repo (`docs/superpowers/specs/2026-08-14-selecao-shift-click-e-persistencia-design.md`) de não montar infraestrutura de teste de componente pra casos assim. Cobertura: `tsc --noEmit` + checagem manual no navegador nas Tarefas 5-7.

- [ ] **Step 1: Implementar `components/pricing/PricingCardShell.tsx`**

```tsx
"use client";

import { ImageOff } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

export function PricingCardGrid({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid gap-3">{children}</div>;
}

export function PricingCardShell({
  checked,
  onCheckboxClick,
  onToggle,
  checkboxLabel,
  thumbnail,
  title,
  subtitle,
  children
}: {
  checked: boolean;
  onCheckboxClick: (event: MouseEvent) => void;
  onToggle: () => void;
  checkboxLabel: string;
  thumbnail: string | null;
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="flex gap-3 rounded-card border p-3"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
    >
      <input
        type="checkbox"
        aria-label={checkboxLabel}
        checked={checked}
        onClick={onCheckboxClick}
        onChange={onToggle}
        className="mt-1 shrink-0"
      />
      <div
        className="h-12 w-12 shrink-0 overflow-hidden rounded-md"
        style={{ background: "var(--line)" }}
      >
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnail} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <ImageOff size={18} style={{ color: "var(--muted)" }} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium" style={{ color: "var(--ink)" }}>{title}</p>
        <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{subtitle}</p>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: `npx tsc --noEmit` limpo pra este arquivo**

Run: `npx tsc --noEmit`
Expected: nenhum erro novo introduzido por este arquivo (os erros pré-existentes dos painéis do Step 5 da Tarefa 2 continuam, são resolvidos nas Tarefas 5-7).

- [ ] **Step 3: Commit**

```bash
git add components/pricing/PricingCardShell.tsx
git commit -m "feat(pricing): shell presentacional compartilhado pro card de produto"
```

---

### Task 5: Mercado Livre — fundir `MlPricingPanel` + `PricingWorkspace` em cards

Esta é a tarefa mais rica (categoria, concorrentes, cupom, simulador por produto continuam só no ML). As demais (Tarefas 6-7) seguem o mesmo padrão com escopo menor.

**Files:**
- Modify: `components/pricing/PricingWorkspace.tsx` — remove os componentes React `PricingWorkspace`/`WorkspaceRow` e os helpers `Header`/`Cell` (só usados por eles); mantém e **exporta** os tipos e funções puras.
- Modify: `components/MlPricingPanel.tsx` — passa a renderizar a lista de cards.
- Modify: `app/precificacao/page.tsx` — para de renderizar `<PricingWorkspace>` separado; passa `decidedResults`/`competitorProducts` pro painel.
- Modify: `tests/pricing-marketplace-ui.test.ts` — ajusta imports/asserções que dependiam do componente antigo.

**Interfaces:**
- Consumes: `buildPricingCardItems`/`AguardandoCardProduct` (`lib/pricing-cards.ts`), `PricingCardGrid`/`PricingCardShell` (`components/pricing/PricingCardShell.tsx`), `mlDecidedResults`/`competitorQueue` (`app/precificacao/page.tsx`, Tarefa 2).
- Produces: `MlPricingPanel` agora aceita `decidedResults: PricingWorkspaceResult[]` e `competitorProducts: PricingCompetitorProductSummary[]` como novas props obrigatórias.

- [ ] **Step 1: Stripar `components/pricing/PricingWorkspace.tsx` pra módulo só de tipos/helpers**

Remova do arquivo: a função `PricingWorkspace` inteira (linhas 152-557), a função `WorkspaceRow` inteira (linhas 559-771), e as funções `Header`/`Cell` (linhas 819-842, só usadas por essas duas). Remova os imports que só existiam pra elas: `ChevronDown, ChevronRight, ImageOff, Loader2, Search, X` de `lucide-react`, `useRouter`, `React, { useCallback, useEffect, useMemo, useRef, useState }` (o que sobrar ainda precisa de `useMemo`? Não — as funções puras que restam não usam hooks, remova `React`/hooks do import), `BlingPricePublisher`, `PricingCompetitorSetPanel`, `PricingCompetitorProductSummary`, `MlCategoryConfirmation`, `MlCouponCalculator`, `MlMarketPosition`, `Input, Button` de `@/components/ui`, `useShiftClickRange`, `money`.

Mantenha e **adicione `export`** em tudo que falta (hoje só `PricingWorkspaceFilter`, `PricingWorkspaceResult`, `PricingWorkspaceProps` e `filterWorkspaceResults` são exportados):

```ts
export function approvalsFromResults(...)
export function recommendedApprovalCandidate(...)
export function sameApprovalCandidate(...)
export function hasWorkspaceAlert(...)
export function filterWorkspaceResults(...) // ja exportado, sem mudanca
export function approvalSituation(...)
export function marginPercentValue(...)
export function formatPercentValue(...)
export function profitColor(...)
export function emptyCompetitorSet(...)
```

O tipo `PricingWorkspaceProps` (linha 50-56) não é mais usado por nada (era só pra props do componente removido) — pode remover.

O arquivo final deve conter só: imports de tipos puros (`fromJsonString` não é mais necessário aqui — era usado no thumbnail do `WorkspaceRow`, remova; `MlApprovalCandidate`, `MlCategoryConfirmation`... reavalie cada import: mantenha só `MarketplaceApproval`, `ProductSimulator`? Não, `ProductSimulator` é componente React usado dentro do card decidido — ele **sai** deste arquivo e passa a ser importado direto de `@/components/PricingDecisionTable` por quem monta o card (Step 3); aqui só sobra o que os helpers puros realmente usam: `MlPricingCategoryStatus`, `isConfirmedMlPricingCategory`, `toPricingDecision`), os 4 tipos exportados, e as 10 funções acima.

- [ ] **Step 2: Rodar `npx tsc --noEmit` e listar os erros (esperado: em `MlCategoryConfirmation.tsx` NÃO deve dar erro — ele só usa o tipo `PricingWorkspaceResult`, que continua exportado do mesmo arquivo; erros esperados só em `MlPricingPanel.tsx` e `app/precificacao/page.tsx`, resolvidos nos próximos steps)**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Reescrever `components/MlPricingPanel.tsx` completo**

```tsx
"use client";

import { ChevronDown, ChevronRight, Download, ImageOff, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";
import { MlSimulateProductModal } from "@/components/MlSimulateProductModal";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import {
  PricingCompetitorSetPanel,
  type PricingCompetitorSetData
} from "@/components/PricingCompetitorSetPanel";
import type { PricingCompetitorProductSummary } from "@/components/PricingCompetitorSetQueue";
import {
  MarketplaceApproval,
  ProductSimulator,
  listingTypePresentation,
  type MlApprovalCandidate
} from "@/components/PricingDecisionTable";
import { MlCategoryConfirmation } from "@/components/pricing/MlCategoryConfirmation";
import { MlCouponCalculator } from "@/components/MlCouponCalculator";
import { MlMarketPosition } from "@/components/pricing/MlMarketPosition";
import { PricingCardGrid, PricingCardShell } from "@/components/pricing/PricingCardShell";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { fromJsonString } from "@/lib/json";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { money, parseBrazilianNumber } from "@/lib/utils";
import { buildPricingCardItems, parseBrazilianCost, type AguardandoCardProduct } from "@/lib/pricing-cards";
import {
  approvalsFromResults,
  approvalSituation,
  filterWorkspaceResults,
  formatPercentValue,
  hasWorkspaceAlert,
  marginPercentValue,
  profitColor,
  recommendedApprovalCandidate,
  sameApprovalCandidate,
  type PricingWorkspaceFilter,
  type PricingWorkspaceResult
} from "@/components/pricing/PricingWorkspace";

export type MlPricingPanelDefaults = {
  marginPercent?: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  reputation?: string | null;
  buyerFreeShipping?: boolean | null;
};

type MlCardFilter = "aguardando" | PricingWorkspaceFilter;

const FILTERS: Array<{ value: MlCardFilter; label: string }> = [
  { value: "aguardando", label: "Aguardando" },
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendentes" },
  { value: "alerts", label: "Alertas" },
  { value: "approved", label: "Aprovados" }
];

function formatDefault(value: number | null | undefined, fallback: string) {
  return value != null && Number.isFinite(value) ? String(value) : fallback;
}

type ApprovalAction = "approve" | "revoke";

export function MlPricingPanel({
  projectId,
  defaults,
  manualPricingProducts,
  decidedResults,
  competitorProducts,
  focusedProductId = null
}: {
  projectId: string;
  defaults?: MlPricingPanelDefaults;
  manualPricingProducts: AguardandoCardProduct[];
  decidedResults: PricingWorkspaceResult[];
  competitorProducts: PricingCompetitorProductSummary[];
  focusedProductId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">(() => focusedProductId ? "manual" : "margin");
  const [marginPercent, setMarginPercent] = useState(() => formatDefault(defaults?.marginPercent, "20"));
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState(() => formatDefault(defaults?.taxPercent, "0"));
  const [extraPercent, setExtraPercent] = useState(() => formatDefault(defaults?.extraPercent, "0"));
  const [extraFixedFee, setExtraFixedFee] = useState(() => formatDefault(defaults?.extraFixedFee, "0"));
  const [reputation, setReputation] = useState(defaults?.reputation || "verde");
  const [shippingType, setShippingType] = useState(defaults?.buyerFreeShipping ? "gratis" : "pago");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MlCardFilter>("aguardando");
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [costErrors, setCostErrors] = useState<Record<string, string>>({});
  const [workspaceResults, setWorkspaceResults] = useState<PricingWorkspaceResult[]>(decidedResults);
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(() => approvalsFromResults(decidedResults));
  const selectionStorageKey = `automatruth:selecao:precificacao-ml:${projectId}`;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(loadSelectionIds(selectionStorageKey)));
  const range = useShiftClickRange<string>();
  const [simulationApprovals, setSimulationApprovals] = useState<Record<string, MlApprovalCandidate>>({});
  const [competitorSets, setCompetitorSets] = useState<Record<string, PricingCompetitorSetData>>(
    () => Object.fromEntries(competitorProducts.map((product) => [product.productId, product.competitorSet]))
  );
  const [approvalActions, setApprovalActions] = useState<Record<string, ApprovalAction>>({});
  const [approvalErrors, setApprovalErrors] = useState<Record<string, string>>({});
  const [competitorsOpenId, setCompetitorsOpenId] = useState<string | null>(null);
  const contextRef = useRef(projectId);
  contextRef.current = projectId;
  const approvalOperationsRef = useRef(new Map<string, { token: number; controller: AbortController }>());
  const approvalTokenRef = useRef(0);
  const lastResetContextRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedIds]);
  }, [selectionStorageKey, selectedIds]);

  useEffect(() => {
    const previousContext = lastResetContextRef.current;
    lastResetContextRef.current = projectId;
    if (previousContext === null || previousContext === projectId) return;
    setWorkspaceResults(decidedResults);
    for (const operation of approvalOperationsRef.current.values()) operation.controller.abort();
    approvalOperationsRef.current.clear();
    setSelectedIds(new Set());
    setApprovalActions({});
    setApprovalErrors({});
    setSimulationApprovals({});
    setCompetitorsOpenId(null);
  }, [projectId]);

  useEffect(() => {
    for (const operation of approvalOperationsRef.current.values()) operation.controller.abort();
    approvalOperationsRef.current.clear();
    setWorkspaceResults(decidedResults);
    const nextApprovals = approvalsFromResults(decidedResults);
    setApprovals(nextApprovals);
    setApprovalActions({});
    setApprovalErrors({});
  }, [decidedResults]);

  useEffect(() => {
    setCompetitorSets(Object.fromEntries(competitorProducts.map((product) => [product.productId, product.competitorSet])));
  }, [competitorProducts]);

  async function saveCost(productId: string) {
    const raw = editedCosts[productId];
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) {
      setCostErrors((current) => ({ ...current, [productId]: "Custo inválido." }));
      return;
    }
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (!response.ok) {
        setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
        return;
      }
      setCostErrors((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      router.refresh();
    } catch {
      setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") {
        if (product.defaultPrice != null && Number.isFinite(product.defaultPrice) && product.defaultPrice > 0) {
          payload[product.id] = product.defaultPrice;
        }
        continue;
      }
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setMessage(`Valor desejado inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    if (Object.keys(payload).length === 0) {
      setMessage("Nenhum valor desejado válido informado.");
      return null;
    }
    return payload;
  }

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
      setMessage(`Preços gerados: ${data.okRows}. Pulados: ${data.skippedRows}. Falhas: ${data.errorRows}.`);
      setProgress(null);
      setLoading(false);
      router.refresh();
    } catch {
      /* silencioso - e um poll, tenta de novo no proximo tick */
    }
  }

  // So aguardando ou decidido-nao-aprovado entram no payload de geracao - um
  // card ja aprovado, quando marcado, serve pra selecao de envio ao Bling
  // (ver publisherSelections), nao pra regeracao.
  function generationSelectedIds(): string[] {
    return [...selectedIds].filter((id) => approvals[id]?.status !== "approved");
  }

  async function generate() {
    const ids = generationSelectedIds();
    if (ids.length === 0) {
      setMessage("Selecione pelo menos um produto para gerar a precificação.");
      return;
    }
    const body: Record<string, unknown> = {
      productReviewIds: ids,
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

  async function runApprovalAction(
    resultId: string,
    action: ApprovalAction,
    request: (signal: AbortSignal) => Promise<void>
  ) {
    if (approvalOperationsRef.current.has(resultId)) return;
    const requestContext = contextRef.current;
    const controller = new AbortController();
    const token = ++approvalTokenRef.current;
    approvalOperationsRef.current.set(resultId, { token, controller });
    setApprovalActions((current) => ({ ...current, [resultId]: action }));
    setApprovalErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        contextRef.current === requestContext &&
        approvalOperationsRef.current.get(resultId)?.token === token
      ) {
        setApprovalErrors((current) => ({
          ...current,
          [resultId]: error instanceof Error ? error.message : "Não foi possível atualizar a aprovação."
        }));
      }
    } finally {
      if (contextRef.current === requestContext && approvalOperationsRef.current.get(resultId)?.token === token) {
        approvalOperationsRef.current.delete(resultId);
        setApprovalActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  async function approve(result: PricingWorkspaceResult) {
    const candidate = simulationApprovals[result.id] ?? recommendedApprovalCandidate(result);
    if (!candidate || candidate.status !== "ready") return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingProductResultId: result.id,
          approvedPriceCents: candidate.approvedPriceCents,
          pricingListingScenarioId: candidate.pricingListingScenarioId
        }),
        signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || data.approval?.status !== "approved") {
        throw new Error(data?.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({
        ...current,
        [result.id]: { id: data.approval.id, status: data.approval.status, approvedPriceCents: data.approval.approvedPriceCents }
      }));
      router.refresh();
    });
  }

  async function revoke(resultId: string, approval: MarketplaceApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, { method: "DELETE", signal });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Não foi possível retirar a aprovação.");
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      router.refresh();
    });
  }

  const cardItems = useMemo(
    () => buildPricingCardItems(manualPricingProducts, workspaceResults),
    [manualPricingProducts, workspaceResults]
  );

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matchesQuery = (name: string, sku: string | null) =>
      !normalizedQuery || `${name} ${sku || ""}`.toLocaleLowerCase().includes(normalizedQuery);
    if (filter === "aguardando") {
      return cardItems.filter((item) => item.kind === "aguardando" && matchesQuery(item.product.name, item.product.sku));
    }
    if (filter === "all") {
      return cardItems.filter((item) =>
        item.kind === "aguardando"
          ? matchesQuery(item.product.name, item.product.sku)
          : matchesQuery(item.result.productName, item.result.sku)
      );
    }
    const decided = filterWorkspaceResults(workspaceResults, filter, query, approvals);
    return decided.map((result) => ({ kind: "decidido" as const, result }));
  }, [cardItems, filter, query, workspaceResults, approvals]);

  function toggleSelection(id: string, event: { checked: boolean }) {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    const ids = range.resolveRangeIds(id, visibleIds);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const rangeId of ids) {
        if (event.checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }

  function selectAllVisible() {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    setSelectedIds(new Set(visibleIds));
  }

  const publisherSelections = useMemo(
    () => workspaceResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (!result.productReviewId || approval?.status !== "approved" || !selectedIds.has(result.productReviewId)) return [];
      return [{ approvalId: approval.id, productReviewId: result.productReviewId }];
    }),
    [approvals, selectedIds, workspaceResults]
  );

  const competitorsOpenResult = competitorsOpenId
    ? workspaceResults.find((result) => result.id === competitorsOpenId) ?? null
    : null;

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique margem, imposto e custos oficiais do Mercado Livre.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button type="button" onClick={() => setMode("margin")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}>
          Por margem
        </button>
        <button type="button" onClick={() => setMode("manual")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}>
          Por valor desejado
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
        <Button onClick={generate} disabled={loading || generationSelectedIds().length === 0}>
          <SlidersHorizontal size={16} /> {loading ? "Gerando..." : "Gerar precificação"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>Simular produto</Button>
        <a className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }} href={`/api/projects/${projectId}/price-sheet`}>
          <Download size={16} /> Baixar planilha com Preço ML
        </a>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Filtros">
          {FILTERS.map((item) => (
            <button key={item.value} type="button" onClick={() => setFilter(item.value)}
              className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
              style={{
                borderColor: filter === item.value ? "var(--ink)" : "var(--line)",
                background: filter === item.value ? "var(--ink)" : "transparent",
                color: filter === item.value ? "var(--panel)" : "var(--muted)"
              }}>
              {item.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={16} style={{ color: "var(--muted)" }} />
          <Input aria-label="Buscar produto ou SKU" className="h-10 w-full pl-9" value={query}
            onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        </label>
        <Button variant="secondary" className="h-9" onClick={selectAllVisible}>Selecionar todos</Button>
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set())}>Limpar seleção</Button>
      </div>

      <PricingCardGrid>
        {visibleItems.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado neste filtro.</p>
        ) : visibleItems.map((item) =>
          item.kind === "aguardando" ? (
            <AguardandoMlCard
              key={item.product.id}
              product={item.product}
              checked={selectedIds.has(item.product.id)}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => toggleSelection(item.product.id, { checked })}
              editedCost={editedCosts[item.product.id]}
              costError={costErrors[item.product.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.product.id]: value }))}
              onCommitCost={() => void saveCost(item.product.id)}
              showDesiredPrice={mode === "manual"}
              desiredPrice={manualPrices[item.product.id] ?? (item.product.defaultPrice != null ? String(item.product.defaultPrice) : "")}
              onDesiredPriceChange={(value) => setManualPrices((current) => ({ ...current, [item.product.id]: value }))}
            />
          ) : (
            <DecidedMlCard
              key={item.result.id}
              result={item.result}
              approval={approvals[item.result.id]}
              candidate={simulationApprovals[item.result.id] ?? recommendedApprovalCandidate(item.result)}
              action={approvalActions[item.result.id]}
              error={approvalErrors[item.result.id]}
              competitorSet={competitorSets[item.result.productReviewId ?? ""] ?? emptyCompetitorSetFor(item.result)}
              checked={Boolean(item.result.productReviewId && selectedIds.has(item.result.productReviewId))}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => item.result.productReviewId && toggleSelection(item.result.productReviewId, { checked })}
              onApprove={() => void approve(item.result)}
              onRevoke={() => {
                const approval = approvals[item.result.id];
                if (approval) void revoke(item.result.id, approval);
              }}
              onResultUpdated={(next) => setWorkspaceResults((current) => current.map((r) => r.id === next.id ? next : r))}
              onCompetitorSetChange={(next) => setCompetitorSets((current) => ({ ...current, [next.rootProductId]: next }))}
              onApprovalCandidate={(candidate) => setSimulationApprovals((current) =>
                sameApprovalCandidate(current[item.result.id], candidate) ? current : { ...current, [item.result.id]: candidate })}
              onReviewCompetitors={() => setCompetitorsOpenId(item.result.id)}
            />
          )
        )}
      </PricingCardGrid>

      {progress && (
        <div className="mt-3" role="status">
          <p className="text-sm font-medium tabular-nums" style={{ color: "var(--ink)" }}>{progress.processed} de {progress.total} produtos processados</p>
          <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div className="h-full rounded-full transition-[width]" style={{ width: `${progress.total ? Math.min(100, (progress.processed / progress.total) * 100) : 0}%`, background: "var(--neon)" }} />
          </div>
        </div>
      )}
      {message && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{message}</p>}
      {simulatorOpen && <MlSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />}

      <BlingPricePublisher
        projectId={projectId}
        marketplace="mercado_livre"
        selections={publisherSelections}
        contextToken={projectId}
        onRetainSelections={(approvalIds) => {
          const productReviewIds = approvalIds
            .map((approvalId) => workspaceResults.find((r) => approvals[r.id]?.id === approvalId)?.productReviewId)
            .filter((id): id is string => Boolean(id));
          setSelectedIds(new Set(productReviewIds));
        }}
      />

      {competitorsOpenResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label={`Concorrentes de ${competitorsOpenResult.productName}`}>
          <div className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-card border" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
            <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <h4 className="font-semibold" style={{ color: "var(--ink)" }}>Concorrentes de {competitorsOpenResult.productName}</h4>
              <button type="button" aria-label="Fechar concorrentes" className="focus-ring rounded-full p-2" onClick={() => setCompetitorsOpenId(null)}>
                <X size={18} />
              </button>
            </div>
            <PricingCompetitorSetPanel
              key={competitorsOpenResult.productReviewId ?? competitorsOpenResult.id}
              productId={competitorSets[competitorsOpenResult.productReviewId ?? ""]?.rootProductId ?? (competitorsOpenResult.productReviewId ?? competitorsOpenResult.id)}
              productName={competitorsOpenResult.productName}
              initialSet={competitorSets[competitorsOpenResult.productReviewId ?? ""] ?? emptyCompetitorSetFor(competitorsOpenResult)}
              onSetChange={(next) => setCompetitorSets((current) => ({ ...current, [next.rootProductId]: next }))}
              presentation="dialog"
            />
          </div>
        </div>
      )}
    </section>
  );
}

function AguardandoMlCard({
  product, checked, onCheckboxClick, onToggle, editedCost, costError, onEditCost, onCommitCost,
  showDesiredPrice, desiredPrice, onDesiredPriceChange
}: {
  product: AguardandoCardProduct;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  editedCost: string | undefined;
  costError: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  showDesiredPrice: boolean;
  desiredPrice: string;
  onDesiredPriceChange: (value: string) => void;
}) {
  return (
    <PricingCardShell
      checked={checked}
      onCheckboxClick={onCheckboxClick}
      onToggle={() => onToggle(!checked)}
      checkboxLabel={`Selecionar ${product.name} para gerar precificação`}
      thumbnail={product.thumbnail}
      title={product.name}
      subtitle={product.sku ? `SKU ${product.sku}` : "Sem SKU"}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input aria-label={`Custo de ${product.name}`} className="mt-1 h-9 w-28 tabular-nums" inputMode="decimal"
            value={editedCost ?? (product.cost != null ? String(product.cost) : "")}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} />
          {costError && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{costError}</p>}
        </label>
        {showDesiredPrice && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Valor desejado (líquido)
            <Input aria-label={`Valor desejado de ${product.name}`} className="mt-1 h-9 w-32 tabular-nums" inputMode="decimal"
              value={desiredPrice} onChange={(event) => onDesiredPriceChange(event.target.value)} />
          </label>
        )}
      </div>
    </PricingCardShell>
  );
}

function DecidedMlCard({
  result, approval, candidate, action, error, competitorSet, checked, onCheckboxClick, onToggle,
  onApprove, onRevoke, onResultUpdated, onCompetitorSetChange, onApprovalCandidate, onReviewCompetitors
}: {
  result: PricingWorkspaceResult;
  approval: MarketplaceApproval | undefined;
  candidate: MlApprovalCandidate | null;
  action: ApprovalAction | undefined;
  error: string | undefined;
  competitorSet: PricingCompetitorSetData;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  onApprove: () => void;
  onRevoke: () => void;
  onResultUpdated: (next: PricingWorkspaceResult) => void;
  onCompetitorSetChange: (next: PricingCompetitorSetData) => void;
  onApprovalCandidate: (candidate: MlApprovalCandidate) => void;
  onReviewCompetitors: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [simulatedPrice, setSimulatedPrice] = useState<number | null>(result.suggestedPrice);
  const [candidateContext, setCandidateContext] = useState<string | null>(null);
  const currentCandidateContext = `${result.id}:${result.categoryRevision}`;
  const currentCandidate = candidateContext === currentCandidateContext ? candidate : null;

  useEffect(() => {
    setSimulatedPrice(result.suggestedPrice);
  }, [result.id, result.suggestedPrice]);

  const handleApprovalCandidate = useCallback((next: MlApprovalCandidate) => {
    setCandidateContext(currentCandidateContext);
    onApprovalCandidate(next);
  }, [currentCandidateContext, onApprovalCandidate]);

  const decision = toPricingDecision(result);
  const approved = approval?.status === "approved";
  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  const canApprove = approvalEligible && currentCandidate?.status === "ready" && !action;
  const situation = approvalSituation({ approval, approvalEligible, selected: checked, linked: Boolean(result.productReview?.blingProductId) });
  const listing = listingTypePresentation(result.listingTypeId);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0] ?? null;
  const taxas = result.suggestedPrice != null && decision.netReceivable != null ? result.suggestedPrice - decision.netReceivable : null;
  const margin = marginPercentValue(decision.profit, result.suggestedPrice);

  return (
    <PricingCardShell
      checked={checked}
      onCheckboxClick={onCheckboxClick}
      onToggle={() => onToggle(!checked)}
      checkboxLabel={approved ? `Selecionar ${result.productName} para envio ao Bling` : `Selecionar ${result.productName} para gerar precificação`}
      thumbnail={thumbnail}
      title={result.productName}
      subtitle={`${result.sku ? `SKU ${result.sku}` : "Sem SKU"}${result.variationCount > 0 ? ` · ${result.variationCount === 1 ? "1 variação" : `${result.variationCount} variações`}` : ""}`}
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Anúncio">{listing.label} · frete {result.buyerFreeShipping ? "grátis" : "pago pelo comprador"}</Field>
        <Field label="Custo">{money(result.cost)}</Field>
        <Field label="Preço recomendado">{money(result.suggestedPrice)}</Field>
        <Field label="Taxas">{taxas != null ? money(taxas) : "—"}</Field>
        <Field label="Você recebe">{decision.netReceivable != null ? money(decision.netReceivable) : "—"}</Field>
        <Field label="Lucro"><span style={{ color: profitColor(decision.profit) }}>{decision.profit != null ? money(decision.profit) : "—"}</span></Field>
        <Field label="Margem">{formatPercentValue(margin)}</Field>
        <Field label="Situação">
          <span style={{ color: situation.color }}>{situation.label}</span>
          {error && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{error}</p>}
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-2">
        {approved ? (
          <Button variant="secondary" className="h-9 whitespace-nowrap px-3" disabled={Boolean(action)} onClick={onRevoke}>
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button className="h-9 whitespace-nowrap px-3" disabled={!canApprove} onClick={onApprove}>
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : currentCandidate?.status === "ready" && currentCandidate.source === "simulated" ? "Aprovar preço simulado" : "Aprovar preço"}
          </Button>
        )}
        <button type="button" className="focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[color:var(--panel-inset)]"
          onClick={() => setOpen((value) => !value)} aria-label={`Detalhes de ${result.productName}`} aria-expanded={open}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>
      {open && (
        <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--line)" }}>
          {result.error ? (
            <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p>
          ) : (
            <div className="grid gap-4">
              <MlCategoryConfirmation result={result} busy={Boolean(action)} onUpdated={onResultUpdated} />
              <MlMarketPosition simulatedPrice={simulatedPrice} competitorSet={competitorSet} onReview={onReviewCompetitors} />
              <ProductSimulator key={currentCandidateContext} result={result} onApprovalCandidate={handleApprovalCandidate} onSimulatedPrice={setSimulatedPrice} />
              <MlCouponCalculator result={result} />
            </div>
          )}
        </div>
      )}
    </PricingCardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="mt-0.5 tabular-nums" style={{ color: "var(--ink)" }}>{children}</p>
    </div>
  );
}

function emptyCompetitorSetFor(result: PricingWorkspaceResult): PricingCompetitorSetData {
  return {
    rootProductId: result.productReviewId ?? result.id,
    rootProductName: result.productName,
    status: "needs_review",
    lastRefreshedAt: null,
    version: null,
    hasSuccessfulRefresh: false,
    activeCount: 0,
    capturedAverage: null,
    selections: []
  };
}

function inputNumber(value: string) {
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}
```

- [ ] **Step 4: Atualizar `app/precificacao/page.tsx` — parar de renderizar `PricingWorkspace` separado, passar as novas props pro `MlPricingPanel`**

Troque o bloco de renderização do painel ML (dentro do `{currentProject ? (marketplace === "mercado_livre" ? (...` — ver Tarefa 2, Step 3, já preparado com `mlDecidedResults`) pra:

```tsx
          <MlPricingPanel
            projectId={currentProject.id}
            defaults={mlRoundDefaults}
            manualPricingProducts={manualPricingProducts}
            decidedResults={mlDecidedResults}
            competitorProducts={competitorQueue}
            focusedProductId={focusedProductId}
          />
```

Remova a importação e a renderização de `<PricingWorkspace ... />` no bloco `{latestRun ? (... ) : ...}` (a Tarefa 2 já isolou o resumo/summary; agora remova só a parte `marketplace === "mercado_livre" ? (<PricingWorkspace .../>) : ...` desse bloco condicional, deixando ainda o branch Shopee/TikTok como está até a Tarefa 6/7 tratar deles). Remova o import `import { PricingWorkspace, type PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";` da lista de imports de componente (o tipo `PricingWorkspaceResult` já é importado via `import type` na Tarefa 2, Step 3 — não duplicar).

- [ ] **Step 5: Ajustar `tests/pricing-marketplace-ui.test.ts` e `tests/pricing-page-competitor-query.test.ts` pros testes que referenciam `PricingWorkspace`/`MlPricingPanel` com as props antigas**

Rode a suíte, veja as falhas, e ajuste caso a caso mantendo a INTENÇÃO de cada teste (o que ele verifica), só trocando:
- Imports de `import { PricingWorkspace } from "@/components/pricing/PricingWorkspace";` pra remover (componente não existe mais) — testes que verificavam ordem/presença de `PricingWorkspace` na árvore (ex.: `tests/pricing-page-competitor-query.test.ts:67-70`, que checa `order.indexOf(MlPricingPanel) < order.indexOf(PricingWorkspace)`) devem ser simplificados pra só checar que `MlPricingPanel` aparece e recebe `decidedResults` com o conteúdo esperado (`panel.props.decidedResults`).
- Testes que buscavam checkbox/botão dentro da tabela antiga (`container.querySelectorAll("tr")`, se algum existir pra ML especificamente) — trocar pra buscar pelo card (`container.querySelectorAll('[role="dialog"]')` continua igual pro modal de concorrentes; cards usam `div`, então troque seletor de linha por seletor de texto/aria-label, que já é o padrão predominante no arquivo).
- Testes que chamavam `<MlPricingPanel manualPricingProducts={...} />` sem `decidedResults`/`competitorProducts` — adicionar esses dois props (`decidedResults: []`, `competitorProducts: []` quando o teste não é sobre eles).

- [ ] **Step 6: Rodar a suíte inteira e corrigir até ficar verde**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-page-competitor-query.test.ts tests/pricing-cost-route.test.ts tests/pricing-decision-table.test.ts tests/pricing-decision-table-component.test.ts`
Expected: PASS.

- [ ] **Step 7: `npx tsc --noEmit` — confirmar que os erros restantes são só nos painéis Shopee/TikTok (esperado, resolvidos nas Tarefas 6-7)**

Run: `npx tsc --noEmit`

- [ ] **Step 8: Checagem manual no navegador**

`npm run dev`, abrir `/precificacao?marketplace=mercado_livre` com um projeto que tenha produtos elegíveis: confirmar que aparecem cards "aguardando" com foto/custo/checkbox desmarcado; marcar 1, clicar "Gerar precificação", confirmar que o card vira "decidido" com preço/lucro/margem; expandir o card e confirmar categoria/concorrentes/simulador/cupom continuam funcionando; aprovar o preço e confirmar que o checkbox agora seleciona pra `BlingPricePublisher`; trocar de aba (Aguardando/Todos/Pendentes/Alertas/Aprovados) e confirmar a lista filtra certo.

- [ ] **Step 9: Commit**

```bash
git add components/pricing/PricingWorkspace.tsx components/MlPricingPanel.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts tests/pricing-page-competitor-query.test.ts
git commit -m "feat(pricing): funde painel e decisoes de preco ML numa lista unica de cards"
```

---

### Task 6: Shopee — fundir `ShopeePricingPanel` + `ShopeePricingTable` em cards

Mesmo padrão da Tarefa 5, com escopo menor (sem categoria/concorrentes/cupom/simulador expansível — só o toggle de tipo de vendedor e o card decidido com preço/fees/lucro/margem).

**Files:**
- Modify: `components/ShopeePricingTable.tsx` — remove `ShopeePricingTable`/`ShopeeRow`/`Header`/`Cell`; mantém e exporta `presentationFor`, `persistedPresentation`, tipos, `approvalsFromResults`, `approvalSituation`, formatadores.
- Modify: `components/ShopeePricingPanel.tsx` — absorve a lista de cards.
- Modify: `app/precificacao/page.tsx` — para de renderizar `<ShopeePricingTable>`; passa `decidedResults`/`configuredStoreId` pro painel.
- Modify: `tests/pricing-marketplace-ui.test.ts`, `tests/shopee-pricing-table-presentation.test.ts` (só o import path).

**Interfaces:**
- Consumes: `buildPricingCardItems`/`AguardandoCardProduct`/`parseBrazilianCost` (Tarefa 3), `PricingCardGrid`/`PricingCardShell` (Tarefa 4), `shopeeDecidedResults` (Tarefa 2).
- Produces: `ShopeePricingPanel` aceita `decidedResults: ShopeePricingTableResult[]` e `configuredStoreId?: string | null` como novas props.

- [ ] **Step 1: Atualizar `tests/shopee-pricing-table-presentation.test.ts` — só o import path**

Troque a linha 2:

```ts
import { persistedPresentation, presentationFor } from "@/components/ShopeePricingTable";
```

Sem mudança de conteúdo — este arquivo só usa as funções puras, que continuam no mesmo arquivo/caminho (só o componente React some).

- [ ] **Step 2: Stripar `components/ShopeePricingTable.tsx` pra módulo só de tipos/helpers**

Remova a função `ShopeePricingTable` (linhas 72-404) e `ShopeeRow` (linhas 406-572), `Header`/`Cell` (linhas 762-785). Remova imports só usados por elas: `useRouter`, `React, { useEffect, useMemo, useRef, useState }` (troque por nada — as funções puras que restam não usam React), `ImageOff, Loader2` de `lucide-react`, `Button, Input` de `@/components/ui`, `BlingPricePublisher`/`BlingPublisherSelection`, `useShiftClickRange`, `loadSelectionIds`/`saveSelectionIds`.

Mantenha e **exporte** tudo que falta: `presentationFor` e `persistedPresentation` já são exportados; adicione `export` em `approvalsFromResults` e `approvalSituation`. Mantenha os tipos `ShopeeApproval` (exporte também — `export type ShopeeApproval = ...`), `ShopeePricingTableResult`, `Presentation`. Mantenha as funções puras internas (`parseFeeBreakdown`, `parseMoneyCents`, `toCents`, `percentToBps`, `roundedPercentAmount`, `normalizeSellerType`, `formatDecimal`, `moneyFromCents`, `percentFromBps`) sem exportar (só usadas dentro do próprio arquivo).

- [ ] **Step 3: Reescrever `components/ShopeePricingPanel.tsx` completo**

```tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageOff, Loader2, SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { ShopeeSimulateProductModal } from "@/components/ShopeeSimulateProductModal";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { PricingCardGrid, PricingCardShell } from "@/components/pricing/PricingCardShell";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { fromJsonString } from "@/lib/json";
import { parseBrazilianNumber } from "@/lib/utils";
import { buildPricingCardItems, parseBrazilianCost, type AguardandoCardProduct } from "@/lib/pricing-cards";
import {
  approvalsFromResults,
  approvalSituation,
  persistedPresentation,
  presentationFor,
  type Presentation,
  type ShopeeApproval,
  type ShopeePricingTableResult
} from "@/components/ShopeePricingTable";

type ShopeeSellerType = "cnpj" | "cpf_under_450" | "cpf_over_450";

type MarketplaceConfig = {
  marketplace: string;
  blingStoreId: string | null;
  sellerType: string | null;
};

type CardFilter = "aguardando" | "todos";
type ApprovalAction = "approve" | "revoke";

const sellerTypes = new Set<ShopeeSellerType>(["cnpj", "cpf_under_450", "cpf_over_450"]);

function normalizeSellerType(value: string | null | undefined): ShopeeSellerType {
  return sellerTypes.has(value as ShopeeSellerType) ? value as ShopeeSellerType : "cnpj";
}

function moneyFromCents(value: number) {
  return `R$ ${(value / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000);
}

export function ShopeePricingPanel({
  projectId,
  manualPricingProducts,
  decidedResults,
  configuredStoreId
}: {
  projectId: string;
  manualPricingProducts: AguardandoCardProduct[];
  decidedResults: ShopeePricingTableResult[];
  configuredStoreId?: string | null;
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
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const configEpochRef = useRef(0);
  const generationEpochRef = useRef(0);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CardFilter>("aguardando");
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, ShopeeApproval>>(() => approvalsFromResults(decidedResults));
  const selectionStorageKey = `automatruth:selecao:precificacao-shopee:${projectId}`;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(loadSelectionIds(selectionStorageKey)));
  const range = useShiftClickRange<string>();
  const [actions, setActions] = useState<Record<string, ApprovalAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const operationsRef = useRef(new Map<string, { token: number; controller: AbortController }>());
  const operationTokenRef = useRef(0);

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
        const response = await fetch(`/api/projects/${projectId}/marketplace-config`, { signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao carregar a configuração Shopee.");
        if (controller.signal.aborted || configEpoch !== configEpochRef.current) return;
        const config = (data.configs as MarketplaceConfig[] | undefined)?.find((item) => item.marketplace === "shopee");
        if (config) {
          setSellerType(normalizeSellerType(config.sellerType));
          setBlingStoreId(config.blingStoreId);
        }
        setConfigReady(true);
      } catch (error) {
        if (controller.signal.aborted || configEpoch !== configEpochRef.current) return;
        setConfigMessage(error instanceof Error ? error.message : "Falha ao carregar a configuração Shopee.");
      } finally {
        if (!controller.signal.aborted && configEpoch === configEpochRef.current) setConfigLoading(false);
      }
    }
    void loadConfig();
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    setApprovals(approvalsFromResults(decidedResults));
    setActions({});
    setErrors({});
  }, [decidedResults]);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedIds]);
  }, [selectionStorageKey, selectedIds]);

  async function updateSellerType(next: ShopeeSellerType) {
    if (configLoading || configSaving || !configReady || generationLoading || next === sellerType) return;
    if (!blingStoreId) {
      setConfigMessage("Configure a loja Shopee do projeto antes de salvar o tipo de vendedor.");
      return;
    }
    const configEpoch = configEpochRef.current;
    setConfigSaving(true);
    setConfigReady(false);
    setConfigMessage("");
    try {
      const response = await fetch(`/api/projects/${projectId}/marketplace-config/shopee`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ blingStoreId, sellerType: next })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o tipo de vendedor.");
      if (configEpoch !== configEpochRef.current) return;
      setSellerType(next);
      setConfigMessage("Tipo de vendedor salvo.");
      router.refresh();
    } catch (error) {
      if (configEpoch !== configEpochRef.current) return;
      setConfigMessage(error instanceof Error ? error.message : "Falha ao salvar o tipo de vendedor.");
    } finally {
      if (configEpoch === configEpochRef.current) {
        setConfigSaving(false);
        setConfigReady(true);
      }
    }
  }

  async function saveCost(productId: string) {
    const raw = editedCosts[productId];
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) return;
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (response.ok) router.refresh();
    } catch {
      /* silencioso - o campo mantem o valor digitado */
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") {
        if (product.defaultPrice != null && Number.isFinite(product.defaultPrice) && product.defaultPrice > 0) {
          payload[product.id] = product.defaultPrice;
        }
        continue;
      }
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setGenerationMessage(`Valor desejado inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    if (Object.keys(payload).length === 0) {
      setGenerationMessage("Nenhum valor desejado válido informado.");
      return null;
    }
    return payload;
  }

  function generationSelectedIds(): string[] {
    return [...selectedIds].filter((id) => approvals[id]?.status !== "approved");
  }

  async function generate() {
    if (configLoading || configSaving || !configReady || generationLoading) return;
    const ids = generationSelectedIds();
    if (ids.length === 0) {
      setGenerationMessage("Selecione pelo menos um produto para gerar a precificação.");
      return;
    }
    const body: Record<string, unknown> = {
      productReviewIds: ids,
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
      const response = await fetch(`/api/projects/${projectId}/generate-shopee-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar preços Shopee.");
      if (configEpoch !== configEpochRef.current || generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(`Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`);
      router.refresh();
    } catch (error) {
      if (configEpoch !== configEpochRef.current || generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(error instanceof Error ? error.message : "Falha ao gerar preços Shopee.");
    } finally {
      if (configEpoch === configEpochRef.current && generationEpoch === generationEpochRef.current) setGenerationLoading(false);
    }
  }

  const normalizedSellerType = normalizeSellerType(sellerType);
  const sellerTypeMismatch = false; // painel Shopee sempre le o sellerType configurado atual - sem duas fontes divergentes aqui, ao contrario da tabela antiga que recebia sellerType da rodada.

  async function runApprovalAction(resultId: string, action: ApprovalAction, request: (signal: AbortSignal) => Promise<void>) {
    if (operationsRef.current.has(resultId)) return;
    const controller = new AbortController();
    const token = ++operationTokenRef.current;
    operationsRef.current.set(resultId, { token, controller });
    setActions((current) => ({ ...current, [resultId]: action }));
    setErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && operationsRef.current.get(resultId)?.token === token) {
        setErrors((current) => ({ ...current, [resultId]: error instanceof Error ? error.message : "Não foi possível atualizar a aprovação." }));
      }
    } finally {
      if (operationsRef.current.get(resultId)?.token === token) {
        operationsRef.current.delete(resultId);
        setActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  async function approve(result: ShopeePricingTableResult) {
    const presentation = presentationFor(result, editedPrices[result.id], editedCosts[result.id], normalizedSellerType);
    if (!presentation) return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pricingProductResultId: result.id, approvedPriceCents: presentation.priceCents, pricingListingScenarioId: null }),
        signal
      });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.approval || data.approval.status !== "approved") {
        throw new Error(data.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({ ...current, [result.id]: { id: data.approval.id, status: "approved", approvedPriceCents: data.approval.approvedPriceCents } }));
      router.refresh();
    });
  }

  async function revoke(resultId: string, approval: ShopeeApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, { method: "DELETE", signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível retirar a aprovação.");
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      router.refresh();
    });
  }

  const cardItems = useMemo(() => buildPricingCardItems(manualPricingProducts, decidedResults), [manualPricingProducts, decidedResults]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matches = (name: string, sku: string | null) => !normalizedQuery || `${name} ${sku || ""}`.toLocaleLowerCase().includes(normalizedQuery);
    return cardItems.filter((item) => {
      if (filter === "aguardando" && item.kind !== "aguardando") return false;
      return item.kind === "aguardando" ? matches(item.product.name, item.product.sku) : matches(item.result.productName, item.result.sku);
    });
  }, [cardItems, filter, query]);

  function toggleSelection(id: string, checked: boolean) {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    const ids = range.resolveRangeIds(id, visibleIds);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const rangeId of ids) {
        if (checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }

  const publisherSelections = useMemo(
    () => decidedResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (!result.productReviewId || approval?.status !== "approved" || !selectedIds.has(result.productReviewId)) return [];
      return [{ approvalId: approval.id, productReviewId: result.productReviewId }];
    }),
    [approvals, decidedResults, selectedIds]
  );

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="shopee-pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="shopee-pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique o tipo de vendedor, a margem e os encargos da Shopee.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button type="button" onClick={() => setMode("margin")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}>
          Por margem
        </button>
        <button type="button" onClick={() => setMode("manual")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}>
          Por valor desejado
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de vendedor
          <Select className="mt-1 h-9 w-64" value={sellerType} disabled={configLoading || configSaving || !configReady || generationLoading}
            onChange={(event) => void updateSellerType(event.target.value as ShopeeSellerType)}>
            <option value="cnpj">CNPJ</option>
            <option value="cpf_under_450">CPF até 450 pedidos em 90 dias</option>
            <option value="cpf_over_450">CPF acima de 450 pedidos em 90 dias</option>
          </Select>
        </label>
        {mode === "margin" && <NumberField label="Margem %" value={marginPercent} onChange={setMarginPercent} />}
        <NumberField label="Imposto %" value={taxPercent} onChange={setTaxPercent} />
        <NumberField label="Encargo extra %" value={extraPercent} onChange={setExtraPercent} />
        <NumberField label="Encargo extra R$" value={extraFixedFee} onChange={setExtraFixedFee} />
        <Button onClick={generate} disabled={generationLoading || configLoading || configSaving || !configReady || generationSelectedIds().length === 0}>
          <SlidersHorizontal size={16} /> {generationLoading ? "Gerando..." : "Gerar precificação Shopee"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>Simular produto</Button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-2" aria-label="Filtros">
          {([["aguardando", "Aguardando"], ["todos", "Todos"]] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
              style={{
                borderColor: filter === value ? "var(--ink)" : "var(--line)",
                background: filter === value ? "var(--ink)" : "transparent",
                color: filter === value ? "var(--panel)" : "var(--muted)"
              }}>
              {label}
            </button>
          ))}
        </div>
        <Input aria-label="Buscar produto ou SKU" className="h-9 w-64" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set(visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id))))}>Selecionar todos</Button>
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set())}>Limpar seleção</Button>
      </div>

      <PricingCardGrid>
        {visibleItems.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado neste filtro.</p>
        ) : visibleItems.map((item) =>
          item.kind === "aguardando" ? (
            <AguardandoShopeeCard key={item.product.id} product={item.product}
              checked={selectedIds.has(item.product.id)}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => toggleSelection(item.product.id, checked)}
              editedCost={editedCosts[item.product.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.product.id]: value }))}
              onCommitCost={() => void saveCost(item.product.id)}
              showDesiredPrice={mode === "manual"}
              desiredPrice={manualPrices[item.product.id] ?? (item.product.defaultPrice != null ? String(item.product.defaultPrice) : "")}
              onDesiredPriceChange={(value) => setManualPrices((current) => ({ ...current, [item.product.id]: value }))}
            />
          ) : (
            <DecidedShopeeCard key={item.result.id} result={item.result}
              sellerType={normalizedSellerType}
              editedPrice={editedPrices[item.result.id]}
              editedCost={editedCosts[item.result.id]}
              approval={approvals[item.result.id]}
              action={actions[item.result.id]}
              error={errors[item.result.id]}
              checked={Boolean(item.result.productReviewId && selectedIds.has(item.result.productReviewId))}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => item.result.productReviewId && toggleSelection(item.result.productReviewId, checked)}
              onEditPrice={(value) => {
                setEditedPrices((current) => ({ ...current, [item.result.id]: value }));
                setErrors((current) => ({ ...current, [item.result.id]: "" }));
              }}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.result.id]: value }))}
              onCommitCost={() => void saveCost(item.result.productReviewId ?? item.result.id)}
              onApprove={() => void approve(item.result)}
              onRevoke={() => {
                const approval = approvals[item.result.id];
                if (approval) void revoke(item.result.id, approval);
              }}
            />
          )
        )}
      </PricingCardGrid>

      {configMessage && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{configMessage}</p>}
      {generationMessage && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{generationMessage}</p>}
      {simulatorOpen && <ShopeeSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />}

      <BlingPricePublisher
        projectId={projectId}
        marketplace="shopee"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        sellerType={normalizedSellerType}
        contextToken={projectId}
        onRetainSelections={(approvalIds) => {
          const productReviewIds = approvalIds
            .map((approvalId) => decidedResults.find((r) => approvals[r.id]?.id === approvalId)?.productReviewId)
            .filter((id): id is string => Boolean(id));
          setSelectedIds(new Set(productReviewIds));
        }}
      />
    </section>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
      {label}
      <Input className="mt-1 h-9 w-24 tabular-nums" value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" />
    </label>
  );
}

function AguardandoShopeeCard({
  product, checked, onCheckboxClick, onToggle, editedCost, onEditCost, onCommitCost, showDesiredPrice, desiredPrice, onDesiredPriceChange
}: {
  product: AguardandoCardProduct;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  editedCost: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  showDesiredPrice: boolean;
  desiredPrice: string;
  onDesiredPriceChange: (value: string) => void;
}) {
  return (
    <PricingCardShell checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={`Selecionar ${product.name} para gerar precificação`} thumbnail={product.thumbnail}
      title={product.name} subtitle={product.sku ? `SKU ${product.sku}` : "Sem SKU"}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input aria-label={`Custo de ${product.name}`} className="mt-1 h-9 w-28 tabular-nums" inputMode="decimal"
            value={editedCost ?? (product.cost != null ? String(product.cost) : "")} onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} />
        </label>
        {showDesiredPrice && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Valor desejado (líquido)
            <Input aria-label={`Valor desejado de ${product.name}`} className="mt-1 h-9 w-32 tabular-nums" inputMode="decimal"
              value={desiredPrice} onChange={(event) => onDesiredPriceChange(event.target.value)} />
          </label>
        )}
      </div>
    </PricingCardShell>
  );
}

function DecidedShopeeCard({
  result, sellerType, editedPrice, editedCost, approval, action, error, checked, onCheckboxClick, onToggle,
  onEditPrice, onEditCost, onCommitCost, onApprove, onRevoke
}: {
  result: ShopeePricingTableResult;
  sellerType: ShopeeSellerType;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: ShopeeApproval | undefined;
  action: ApprovalAction | undefined;
  error: string | undefined;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  onEditPrice: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: () => void;
}) {
  const presentation = useMemo(() => presentationFor(result, editedPrice, editedCost, sellerType), [editedPrice, editedCost, result, sellerType]);
  const approved = approval?.status === "approved";
  const situation = approvalSituation({ approval, sellerTypeMismatch: false, selected: checked, linked: Boolean(result.productReview?.blingProductId) });
  const initialPrice = result.suggestedPrice == null ? "" : String(result.suggestedPrice);
  const initialCost = result.cost == null ? "" : String(result.cost);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0] ?? null;

  return (
    <PricingCardShell checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={approved ? `Selecionar ${result.productName} para envio ao Bling` : `Selecionar ${result.productName} para gerar precificação`}
      thumbnail={thumbnail} title={result.productName} subtitle={`Produto-pai · ${result.sku || "Sem SKU"}`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input className="mt-1 h-9 w-28 tabular-nums" aria-label={`Custo de ${result.productName}`} value={editedCost ?? initialCost}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} inputMode="decimal" disabled={Boolean(action)} />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Preço
          <Input className="mt-1 h-9 w-32 tabular-nums" aria-label={`Preço de ${result.productName}`} value={editedPrice ?? initialPrice}
            onChange={(event) => onEditPrice(event.target.value)} inputMode="decimal" disabled={Boolean(action)} />
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Taxas">{presentation ? moneyFromCents(presentation.totalFeeCents) : "Preço inválido"}</Field>
        <Field label="Você recebe">{presentation ? moneyFromCents(presentation.netReceivableCents) : "—"}</Field>
        <Field label="Lucro">{presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}</Field>
        <Field label="Margem">{presentation?.marginBps != null ? percentFromBps(presentation.marginBps) : "—"}</Field>
        <Field label="Situação">
          <span style={{ color: situation.color }}>{situation.label}</span>
          {error && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{error}</p>}
        </Field>
      </div>
      <div className="mt-3">
        {approved ? (
          <Button variant="secondary" className="h-9 whitespace-nowrap px-3" disabled={Boolean(action)} onClick={onRevoke}>
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button className="h-9 whitespace-nowrap px-3" disabled={!presentation || Boolean(action)} onClick={onApprove}>
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : "Aprovar preço"}
          </Button>
        )}
      </div>
    </PricingCardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="mt-0.5 tabular-nums" style={{ color: "var(--ink)" }}>{children}</p>
    </div>
  );
}
```

- [ ] **Step 4: Atualizar `app/precificacao/page.tsx` — parar de renderizar `ShopeePricingTable` separado**

Troque o branch `marketplace === "shopee"` do painel pra:

```tsx
          <ShopeePricingPanel
            projectId={currentProject.id}
            manualPricingProducts={manualPricingProducts}
            decidedResults={shopeeDecidedResults}
            configuredStoreId={currentMarketplaceConfig?.blingStoreId}
          />
```

Remova a renderização de `<ShopeePricingTable .../>` no bloco condicional de baixo e o import `import { ShopeePricingTable } from "@/components/ShopeePricingTable";` (mantenha só o `import type { ShopeePricingTableResult }` já adicionado na Tarefa 2).

- [ ] **Step 5: Ajustar `tests/pricing-marketplace-ui.test.ts`** pros testes Shopee que referenciam `ShopeePricingTable`/props antigas do painel (mesma orientação da Tarefa 5, Step 5, aplicada aos testes Shopee: `findComponent(page, ShopeePricingTable)`, headers `th`, `container.querySelectorAll("tr")` — trocar pelo card equivalente, mantendo o que cada teste verifica).

- [ ] **Step 6: Rodar a suíte e corrigir até verde**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts tests/shopee-pricing-table-presentation.test.ts tests/pricing-page-competitor-query.test.ts`
Expected: PASS.

- [ ] **Step 7: `npx tsc --noEmit`** — confirma que os erros restantes são só no painel TikTok.

- [ ] **Step 8: Checagem manual no navegador** em `/precificacao?marketplace=shopee`, mesmo roteiro do Step 8 da Tarefa 5 (sem os itens exclusivos do ML).

- [ ] **Step 9: Commit**

```bash
git add components/ShopeePricingTable.tsx components/ShopeePricingPanel.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts tests/shopee-pricing-table-presentation.test.ts
git commit -m "feat(pricing): funde painel e decisoes de preco Shopee numa lista unica de cards"
```

---

### Task 7: TikTok Shop — fundir `TikTokPricingPanel` + `TikTokPricingTable` em cards; remover `ManualPriceGrid`

Mesmo padrão da Tarefa 6, incluindo a simulação de comissão de afiliado (não persiste, só recalcula na tela).

**Files:**
- Modify: `components/TikTokPricingTable.tsx` — remove `TikTokPricingTable`/`TikTokRow`/`Header`/`Cell`; mantém e exporta `presentationFor`, `persistedPresentation`, tipos, `approvalsFromResults`, `approvalSituation`, formatadores, funções de afiliado.
- Modify: `components/TikTokPricingPanel.tsx` — absorve a lista de cards + comissão de afiliado.
- Modify: `app/precificacao/page.tsx` — para de renderizar `<TikTokPricingTable>`.
- Delete: `components/ManualPriceGrid.tsx` (depois de confirmar que ML/Shopee/TikTok não o importam mais).
- Modify: `tests/pricing-marketplace-ui.test.ts`, `tests/tiktok-pricing-table-presentation.test.ts` (import path).

**Interfaces:**
- Consumes: mesmas peças compartilhadas das Tarefas 3-4; `tiktokDecidedResults` (Tarefa 2).
- Produces: `TikTokPricingPanel` aceita `decidedResults: TikTokPricingTableResult[]` e `configuredStoreId?: string | null`.

- [ ] **Step 1: Atualizar `tests/tiktok-pricing-table-presentation.test.ts` — só o import path** (mesma transformação do Step 1 da Tarefa 6, trocando `@/components/TikTokPricingTable` — permanece o mesmo caminho, sem mudança real já que o arquivo continua existindo).

- [ ] **Step 2: Stripar `components/TikTokPricingTable.tsx` pra módulo só de tipos/helpers**, removendo `TikTokPricingTable`/`TikTokRow`/`Header`/`Cell`, mantendo e exportando: `presentationFor`, `persistedPresentation`, `approvalsFromResults`, `approvalSituation`, tipos (`TikTokApproval` — adicionar `export`), `affiliateNetReceivableCents`, `affiliateProfitCentsFor`, `affiliateMarginBps`, `affiliateFeeCentsFor` (adicionar `export` nas que faltarem), e os formatadores/parsers puros (sem exportar os que só uso interno: `parseFeeBreakdown`, `parseMoneyCents`, `toCents`, `parsePercentValue`, `percentToBps`, `roundedPercentAmount`, `formatDecimal`, `moneyFromCents`, `percentFromBps`).

- [ ] **Step 3: Reescrever `components/TikTokPricingPanel.tsx` completo**

Sem `sellerType`/config de loja Shopee (sem `useEffect` de carregar config, sem `updateSellerType`); mantém o campo "Comissão de afiliado %" e as 3 colunas extra no card decidido (Você recebe / Lucro / Margem "(afiliado)"); `presentationFor`/`approve` usam a assinatura de 3 argumentos do TikTok (sem `sellerType`); chave de seleção `automatruth:selecao:precificacao-tiktok:${projectId}`; endpoint `/api/projects/${projectId}/generate-tiktok-prices`; `BlingPricePublisher marketplace="tiktok"` sem prop `sellerType`.

```tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageOff, Loader2, SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { TikTokSimulateProductModal } from "@/components/TikTokSimulateProductModal";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { PricingCardGrid, PricingCardShell } from "@/components/pricing/PricingCardShell";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { fromJsonString } from "@/lib/json";
import { parseBrazilianNumber } from "@/lib/utils";
import { buildPricingCardItems, parseBrazilianCost, type AguardandoCardProduct } from "@/lib/pricing-cards";
import {
  affiliateMarginBps,
  affiliateNetReceivableCents,
  affiliateProfitCentsFor,
  approvalsFromResults,
  approvalSituation,
  percentToBps,
  persistedPresentation,
  presentationFor,
  type Presentation,
  type TikTokApproval,
  type TikTokPricingTableResult
} from "@/components/TikTokPricingTable";

type CardFilter = "aguardando" | "todos";
type ApprovalAction = "approve" | "revoke";

function parsePercentValue(value: string): number {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return 0;
  const normalized = compact.includes(",") ? compact.replace(/\./g, "").replace(",", ".") : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function moneyFromCents(value: number) {
  return `R$ ${(value / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000);
}

export function TikTokPricingPanel({
  projectId,
  manualPricingProducts,
  decidedResults,
  configuredStoreId
}: {
  projectId: string;
  manualPricingProducts: AguardandoCardProduct[];
  decidedResults: TikTokPricingTableResult[];
  configuredStoreId?: string | null;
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
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [affiliatePercent, setAffiliatePercent] = useState("0");
  const affiliateBps = percentToBps(parsePercentValue(affiliatePercent));
  const generationEpochRef = useRef(0);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CardFilter>("aguardando");
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(() => approvalsFromResults(decidedResults));
  const selectionStorageKey = `automatruth:selecao:precificacao-tiktok:${projectId}`;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(loadSelectionIds(selectionStorageKey)));
  const range = useShiftClickRange<string>();
  const [actions, setActions] = useState<Record<string, ApprovalAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const operationsRef = useRef(new Map<string, { token: number; controller: AbortController }>());
  const operationTokenRef = useRef(0);

  useEffect(() => {
    setApprovals(approvalsFromResults(decidedResults));
    setActions({});
    setErrors({});
  }, [decidedResults]);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedIds]);
  }, [selectionStorageKey, selectedIds]);

  async function saveCost(productId: string) {
    const raw = editedCosts[productId];
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) return;
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (response.ok) router.refresh();
    } catch {
      /* silencioso - o campo mantem o valor digitado */
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      if (raw == null || raw.trim() === "") {
        if (product.defaultPrice != null && Number.isFinite(product.defaultPrice) && product.defaultPrice > 0) {
          payload[product.id] = product.defaultPrice;
        }
        continue;
      }
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setGenerationMessage(`Valor desejado inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    if (Object.keys(payload).length === 0) {
      setGenerationMessage("Nenhum valor desejado válido informado.");
      return null;
    }
    return payload;
  }

  function generationSelectedIds(): string[] {
    return [...selectedIds].filter((id) => approvals[id]?.status !== "approved");
  }

  async function generate() {
    if (generationLoading) return;
    const ids = generationSelectedIds();
    if (ids.length === 0) {
      setGenerationMessage("Selecione pelo menos um produto para gerar a precificação.");
      return;
    }
    const body: Record<string, unknown> = {
      productReviewIds: ids,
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
      const response = await fetch(`/api/projects/${projectId}/generate-tiktok-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar preços TikTok Shop.");
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(`Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`);
      router.refresh();
    } catch (error) {
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(error instanceof Error ? error.message : "Falha ao gerar preços TikTok Shop.");
    } finally {
      if (generationEpoch === generationEpochRef.current) setGenerationLoading(false);
    }
  }

  async function runApprovalAction(resultId: string, action: ApprovalAction, request: (signal: AbortSignal) => Promise<void>) {
    if (operationsRef.current.has(resultId)) return;
    const controller = new AbortController();
    const token = ++operationTokenRef.current;
    operationsRef.current.set(resultId, { token, controller });
    setActions((current) => ({ ...current, [resultId]: action }));
    setErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && operationsRef.current.get(resultId)?.token === token) {
        setErrors((current) => ({ ...current, [resultId]: error instanceof Error ? error.message : "Não foi possível atualizar a aprovação." }));
      }
    } finally {
      if (operationsRef.current.get(resultId)?.token === token) {
        operationsRef.current.delete(resultId);
        setActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  async function approve(result: TikTokPricingTableResult) {
    const presentation = presentationFor(result, editedPrices[result.id], editedCosts[result.id]);
    if (!presentation) return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pricingProductResultId: result.id, approvedPriceCents: presentation.priceCents, pricingListingScenarioId: null }),
        signal
      });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.approval || data.approval.status !== "approved") {
        throw new Error(data.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({ ...current, [result.id]: { id: data.approval.id, status: "approved", approvedPriceCents: data.approval.approvedPriceCents } }));
      router.refresh();
    });
  }

  async function revoke(resultId: string, approval: TikTokApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, { method: "DELETE", signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível retirar a aprovação.");
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      router.refresh();
    });
  }

  const cardItems = useMemo(() => buildPricingCardItems(manualPricingProducts, decidedResults), [manualPricingProducts, decidedResults]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matches = (name: string, sku: string | null) => !normalizedQuery || `${name} ${sku || ""}`.toLocaleLowerCase().includes(normalizedQuery);
    return cardItems.filter((item) => {
      if (filter === "aguardando" && item.kind !== "aguardando") return false;
      return item.kind === "aguardando" ? matches(item.product.name, item.product.sku) : matches(item.result.productName, item.result.sku);
    });
  }, [cardItems, filter, query]);

  function toggleSelection(id: string, checked: boolean) {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    const ids = range.resolveRangeIds(id, visibleIds);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const rangeId of ids) {
        if (checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }

  const publisherSelections = useMemo(
    () => decidedResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (!result.productReviewId || approval?.status !== "approved" || !selectedIds.has(result.productReviewId)) return [];
      return [{ approvalId: approval.id, productReviewId: result.productReviewId }];
    }),
    [approvals, decidedResults, selectedIds]
  );

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="tiktok-pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="tiktok-pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique a margem e os encargos do TikTok Shop.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button type="button" onClick={() => setMode("margin")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}>
          Por margem
        </button>
        <button type="button" onClick={() => setMode("manual")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}>
          Por valor desejado
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && <NumberField label="Margem %" value={marginPercent} onChange={setMarginPercent} />}
        <NumberField label="Imposto %" value={taxPercent} onChange={setTaxPercent} />
        <NumberField label="Encargo extra %" value={extraPercent} onChange={setExtraPercent} />
        <NumberField label="Encargo extra R$" value={extraFixedFee} onChange={setExtraFixedFee} />
        <NumberField label="Comissão de afiliado %" value={affiliatePercent} onChange={setAffiliatePercent} />
        <Button onClick={generate} disabled={generationLoading || generationSelectedIds().length === 0}>
          <SlidersHorizontal size={16} /> {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>Simular produto</Button>
      </div>
      <p className="mt-2 max-w-sm text-xs" style={{ color: "var(--muted)" }}>
        Comissão de afiliado é simulação ao vivo — mostra quanto sobra e qual margem fica se a venda vier de um afiliado que cobra essa comissão. Não afeta o preço gerado nem é salva.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-2" aria-label="Filtros">
          {([["aguardando", "Aguardando"], ["todos", "Todos"]] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
              style={{
                borderColor: filter === value ? "var(--ink)" : "var(--line)",
                background: filter === value ? "var(--ink)" : "transparent",
                color: filter === value ? "var(--panel)" : "var(--muted)"
              }}>
              {label}
            </button>
          ))}
        </div>
        <Input aria-label="Buscar produto ou SKU" className="h-9 w-64" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set(visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id))))}>Selecionar todos</Button>
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set())}>Limpar seleção</Button>
      </div>

      <PricingCardGrid>
        {visibleItems.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado neste filtro.</p>
        ) : visibleItems.map((item) =>
          item.kind === "aguardando" ? (
            <AguardandoTikTokCard key={item.product.id} product={item.product}
              checked={selectedIds.has(item.product.id)}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => toggleSelection(item.product.id, checked)}
              editedCost={editedCosts[item.product.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.product.id]: value }))}
              onCommitCost={() => void saveCost(item.product.id)}
              showDesiredPrice={mode === "manual"}
              desiredPrice={manualPrices[item.product.id] ?? (item.product.defaultPrice != null ? String(item.product.defaultPrice) : "")}
              onDesiredPriceChange={(value) => setManualPrices((current) => ({ ...current, [item.product.id]: value }))}
            />
          ) : (
            <DecidedTikTokCard key={item.result.id} result={item.result}
              affiliateBps={affiliateBps}
              editedPrice={editedPrices[item.result.id]}
              editedCost={editedCosts[item.result.id]}
              approval={approvals[item.result.id]}
              action={actions[item.result.id]}
              error={errors[item.result.id]}
              checked={Boolean(item.result.productReviewId && selectedIds.has(item.result.productReviewId))}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => item.result.productReviewId && toggleSelection(item.result.productReviewId, checked)}
              onEditPrice={(value) => {
                setEditedPrices((current) => ({ ...current, [item.result.id]: value }));
                setErrors((current) => ({ ...current, [item.result.id]: "" }));
              }}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.result.id]: value }))}
              onCommitCost={() => void saveCost(item.result.productReviewId ?? item.result.id)}
              onApprove={() => void approve(item.result)}
              onRevoke={() => {
                const approval = approvals[item.result.id];
                if (approval) void revoke(item.result.id, approval);
              }}
            />
          )
        )}
      </PricingCardGrid>

      {generationMessage && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{generationMessage}</p>}
      {simulatorOpen && <TikTokSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />}

      <BlingPricePublisher
        projectId={projectId}
        marketplace="tiktok"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        contextToken={projectId}
        onRetainSelections={(approvalIds) => {
          const productReviewIds = approvalIds
            .map((approvalId) => decidedResults.find((r) => approvals[r.id]?.id === approvalId)?.productReviewId)
            .filter((id): id is string => Boolean(id));
          setSelectedIds(new Set(productReviewIds));
        }}
      />
    </section>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
      {label}
      <Input className="mt-1 h-9 w-24 tabular-nums" value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" />
    </label>
  );
}

function AguardandoTikTokCard({
  product, checked, onCheckboxClick, onToggle, editedCost, onEditCost, onCommitCost, showDesiredPrice, desiredPrice, onDesiredPriceChange
}: {
  product: AguardandoCardProduct;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  editedCost: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  showDesiredPrice: boolean;
  desiredPrice: string;
  onDesiredPriceChange: (value: string) => void;
}) {
  return (
    <PricingCardShell checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={`Selecionar ${product.name} para gerar precificação`} thumbnail={product.thumbnail}
      title={product.name} subtitle={product.sku ? `SKU ${product.sku}` : "Sem SKU"}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input aria-label={`Custo de ${product.name}`} className="mt-1 h-9 w-28 tabular-nums" inputMode="decimal"
            value={editedCost ?? (product.cost != null ? String(product.cost) : "")} onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} />
        </label>
        {showDesiredPrice && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Valor desejado (líquido)
            <Input aria-label={`Valor desejado de ${product.name}`} className="mt-1 h-9 w-32 tabular-nums" inputMode="decimal"
              value={desiredPrice} onChange={(event) => onDesiredPriceChange(event.target.value)} />
          </label>
        )}
      </div>
    </PricingCardShell>
  );
}

function DecidedTikTokCard({
  result, affiliateBps, editedPrice, editedCost, approval, action, error, checked, onCheckboxClick, onToggle,
  onEditPrice, onEditCost, onCommitCost, onApprove, onRevoke
}: {
  result: TikTokPricingTableResult;
  affiliateBps: number;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  action: ApprovalAction | undefined;
  error: string | undefined;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  onEditPrice: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: () => void;
}) {
  const presentation = useMemo(() => presentationFor(result, editedPrice, editedCost), [editedPrice, editedCost, result]);
  const approved = approval?.status === "approved";
  const situation = approvalSituation({ approval, selected: checked, linked: Boolean(result.productReview?.blingProductId) });
  const initialPrice = result.suggestedPrice == null ? "" : String(result.suggestedPrice);
  const initialCost = result.cost == null ? "" : String(result.cost);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0] ?? null;
  const affiliateProfit = presentation ? affiliateProfitCentsFor(presentation, affiliateBps) : null;
  const affiliateMargin = presentation ? affiliateMarginBps(presentation, affiliateBps) : null;

  return (
    <PricingCardShell checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={approved ? `Selecionar ${result.productName} para envio ao Bling` : `Selecionar ${result.productName} para gerar precificação`}
      thumbnail={thumbnail} title={result.productName} subtitle={`Produto-pai · ${result.sku || "Sem SKU"}`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input className="mt-1 h-9 w-28 tabular-nums" aria-label={`Custo de ${result.productName}`} value={editedCost ?? initialCost}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} inputMode="decimal" disabled={Boolean(action)} />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Preço
          <Input className="mt-1 h-9 w-32 tabular-nums" aria-label={`Preço de ${result.productName}`} value={editedPrice ?? initialPrice}
            onChange={(event) => onEditPrice(event.target.value)} inputMode="decimal" disabled={Boolean(action)} />
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Taxas">{presentation ? moneyFromCents(presentation.totalFeeCents) : "Preço inválido"}</Field>
        <Field label="Você recebe">{presentation ? moneyFromCents(presentation.netReceivableCents) : "—"}</Field>
        <Field label="Lucro">{presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}</Field>
        <Field label="Margem">{presentation?.marginBps != null ? percentFromBps(presentation.marginBps) : "—"}</Field>
        <Field label="Você recebe (afiliado)">{presentation ? moneyFromCents(affiliateNetReceivableCents(presentation, affiliateBps)) : "—"}</Field>
        <Field label="Lucro (afiliado)">{affiliateProfit != null ? moneyFromCents(affiliateProfit) : "—"}</Field>
        <Field label="Margem (afiliado)">{affiliateMargin != null ? percentFromBps(affiliateMargin) : "—"}</Field>
        <Field label="Situação">
          <span style={{ color: situation.color }}>{situation.label}</span>
          {error && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{error}</p>}
        </Field>
      </div>
      <div className="mt-3">
        {approved ? (
          <Button variant="secondary" className="h-9 whitespace-nowrap px-3" disabled={Boolean(action)} onClick={onRevoke}>
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button className="h-9 whitespace-nowrap px-3" disabled={!presentation || Boolean(action)} onClick={onApprove}>
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : "Aprovar preço"}
          </Button>
        )}
      </div>
    </PricingCardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="mt-0.5 tabular-nums" style={{ color: "var(--ink)" }}>{children}</p>
    </div>
  );
}
```

- [ ] **Step 4: Atualizar `app/precificacao/page.tsx` — parar de renderizar `TikTokPricingTable` separado**

Troque o branch `else` (TikTok) do painel pra:

```tsx
          <TikTokPricingPanel
            projectId={currentProject.id}
            manualPricingProducts={manualPricingProducts}
            decidedResults={tiktokDecidedResults}
            configuredStoreId={currentMarketplaceConfig?.blingStoreId}
          />
```

Remova a renderização de `<TikTokPricingTable .../>` restante e o import do componente (mantendo só `import type { TikTokPricingTableResult }`). Confirme com `grep -rn "ManualPriceGrid" app components` que só `components/ManualPriceGrid.tsx` em si ainda aparece (nenhum painel mais o importa).

- [ ] **Step 5: Apagar `components/ManualPriceGrid.tsx`**

```bash
git rm components/ManualPriceGrid.tsx
```

- [ ] **Step 6: Ajustar `tests/pricing-marketplace-ui.test.ts`** pros testes TikTok restantes (mesma orientação das Tarefas 5-6).

- [ ] **Step 7: Rodar a suíte inteira do projeto**

Run: `npm test`
Expected: PASS em tudo (nenhum arquivo referenciando `ManualPriceGrid`/`PricingWorkspace`/`ShopeePricingTable`/`TikTokPricingTable` como componente React deve sobrar).

- [ ] **Step 8: `npx tsc --noEmit` limpo**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 9: Checagem manual no navegador** em `/precificacao?marketplace=tiktok`, mesmo roteiro das Tarefas 5-6, conferindo também a simulação de comissão de afiliado recalculando ao vivo sem persistir.

- [ ] **Step 10: Rodar a suíte completa + typecheck mais uma vez e citar a contagem no changelog** (convenção do repo — ver `HANDOFF.md`)

Run: `npm test && npx tsc --noEmit`

- [ ] **Step 11: Adicionar entrada em `lib/patch-notes.ts`** (feature nova visível ao usuário final):

```ts
{
  date: "2026-08-14",
  title: "Precificação: uma lista só de produtos, com foto e checkbox",
  description: "As duas telas de produto na precificação (custo no topo, decisão embaixo) viraram uma lista única de cards. Selecione os produtos que quer precificar, gere o preço, e o card já mostra o resultado — sem precisar rolar entre duas listas separadas. Vale pra Mercado Livre, Shopee e TikTok Shop."
}
```

- [ ] **Step 12: Commit final**

```bash
git add components/TikTokPricingTable.tsx components/TikTokPricingPanel.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts tests/tiktok-pricing-table-presentation.test.ts lib/patch-notes.ts
git commit -m "feat(pricing): funde painel e decisoes de preco TikTok Shop numa lista unica de cards; remove ManualPriceGrid"
```

---

## Notas pra quem for executar

- As Tarefas 5-7 são as maiores e mais arriscadas (área financeira com histórico de bugs em produção — ver Armadilhas no `CLAUDE.md`). Depois de cada uma, além dos testes automatizados, faça a checagem manual descrita no Step de "checagem manual no navegador" antes de seguir pra próxima — não é opcional dado o histórico desta área.
- Ao ajustar `tests/pricing-marketplace-ui.test.ts` (Steps de "corrigir até verde" nas Tarefas 5-7): a regra é preservar o que cada teste verifica (comportamento), só trocando como ele encontra o elemento na tela (de linha de tabela pra card). Se não estiver claro o que um teste original verificava, leia o teste inteiro antes de alterar — não simplifique a asserção só pra passar.
- `BlingPricePublisher` não muda de interface nesta leva — `selections`/`configuredStoreId`/`contextToken`/`onRetainSelections` continuam os mesmos; só quem monta `publisherSelections` e `onRetainSelections` muda de lugar (agora dentro do painel fundido, referenciando `productReviewId` em vez de `approvalId` pra decidir o que estava selecionado).
