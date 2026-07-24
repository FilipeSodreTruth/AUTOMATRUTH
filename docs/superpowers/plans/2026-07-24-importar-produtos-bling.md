# Importar produtos do Bling (fluxo inverso) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar um botão "Importar do Bling" que puxa os produtos da conta Bling já vinculada ao projeto (via `ProjectBlingApp`) para dentro do `ProductReview`, incluindo o custo estruturado — para continuar cadastros e alimentar a aba de precificação já existente do projeto.

**Architecture:** Espelha a estrutura do export existente. Um novo módulo `lib/bling-import.ts` faz a leitura paginada (`GET /produtos`), o detalhe por produto (`GET /produtos/{id}`, único endpoint que traz `precoCusto`/variações), o mapeamento pro shape do `ProductReview` e o upsert no banco. Uma rota `app/api/import/bling/route.ts` (GET status/contagem, POST executa) expõe isso, chamada por um botão novo (`components/BlingImportButton.tsx`) na página `app/bling/page.tsx`. O upsert casa produtos existentes por `blingProductId` (produtos já exportados antes) com fallback por `sku` — nunca por `rowId`, que vem da planilha de origem e não tem relação com o código Bling.

**Tech Stack:** Next.js 15 App Router, TypeScript, Prisma 5 + PostgreSQL, Vitest.

## Global Constraints

- Upsert por produto: casar por `blingProductId` e, na ausência, por `sku` — nunca por `rowId` (spec seção 3.3).
- Update em produto existente só toca campos de fonte Bling (`sku`, `originalName`, `price`, `cost`, `stock`, `gtin`, `ncm`, `brand`, `blingProductId`, a chave `Custo` dentro de `rawSpreadsheetData`) — nunca campos de curadoria de IA (título/descrição gerados, imagens, `status`, flags de aprovação).
- Custo é gravado nos dois lugares: coluna `cost` (nova) **e** chave `Custo` dentro de `rawSpreadsheetData` (a engine de precificação já lê essa chave — zero mudança nela).
- Produto sem `codigo` (SKU) no Bling é **pulado**, não importado (mesma regra do export, que exige SKU).
- Escopo: só produtos do catálogo, sem vínculos de anúncio de marketplace, sem cron/webhook, sem UI nova de precificação.
- Migration do schema é puramente aditiva (`cost Float?` nullable) — nenhuma linha existente é alterada.

---

## Task 1: Schema — coluna `cost` em `ProductReview`

**Files:**
- Modify: `prisma/schema.prisma` (model `ProductReview`, perto de `price`)
- Create: `prisma/migrations/20260724120000_add_product_review_cost/migration.sql`

**Interfaces:**
- Produces: campo `ProductReview.cost: number | null` disponível no Prisma Client para as demais tasks.

- [ ] **Step 1: Adicionar o campo no schema**

Em `prisma/schema.prisma`, no model `ProductReview`, logo abaixo do campo `price`:

```prisma
  price              Float?
  cost               Float?
  stock              Int?
```

- [ ] **Step 2: Criar a migration manualmente**

Criar o arquivo `prisma/migrations/20260724120000_add_product_review_cost/migration.sql`:

```sql
-- Custo do produto (ex.: vindo do Bling na importacao). Nullable: seguro em
-- tabela existente, historico fica NULL. Consumido por lib/pricing-engine.ts
-- (via rawSpreadsheetData.Custo, espelhado nesta coluna pela importacao Bling).
ALTER TABLE "ProductReview" ADD COLUMN "cost" DOUBLE PRECISION;
```

- [ ] **Step 3: Aplicar a migration e gerar o client**

Run: `npx prisma migrate deploy && npx prisma generate`
Expected: `1 migration found... Applied` e `Generated Prisma Client`.

- [ ] **Step 4: Confirmar que o client reconhece o campo**

Run: `npx tsc --noEmit -p . 2>&1 | head -20` (ou `npm run build` se preferir feedback mais completo)
Expected: sem erros novos relacionados a `ProductReview`/`cost` (o projeto pode já ter avisos pré-existentes não relacionados — ignore-os).

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260724120000_add_product_review_cost
git commit -m "feat(db): adiciona coluna cost em ProductReview"
```

---

## Task 2: `lib/bling-import.ts` — leitura da API (listagem + detalhe)

**Files:**
- Create: `lib/bling-import.ts`
- Test: `tests/bling-import.test.ts`

**Interfaces:**
- Consumes: `blingFetch<T>(path, options, projectId): Promise<{ ok: boolean; status: number; body: T }>` de `lib/bling-client.ts` (assinatura já existente, ver `lib/bling-client.ts:166`).
- Produces:
  - `listBlingProducts(projectId: string): Promise<BlingProductSummary[]>`
  - `getBlingProductDetail(blingId: number, projectId: string): Promise<BlingProductDetail | null>`
  - Tipos `BlingProductSummary`, `BlingVariationDetail`, `BlingProductDetail` (usados pela Task 3).

- [ ] **Step 1: Escrever os testes de `listBlingProducts` e `getBlingProductDetail`**

Criar `tests/bling-import.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));

import { listBlingProducts, getBlingProductDetail } from "@/lib/bling-import";

beforeEach(() => {
  blingFetch.mockReset();
});

describe("listBlingProducts", () => {
  it("pagina ate a pagina incompleta", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: Array.from({ length: 100 }, (_, i) => ({ id: i, codigo: `S${i}` })) } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 100, codigo: "S100" }] } });

    const products = await listBlingProducts("proj1");

    expect(products).toHaveLength(101);
    expect(blingFetch).toHaveBeenCalledTimes(2);
    expect(blingFetch.mock.calls[0][1]).toMatchObject({ query: { pagina: 1, limite: 100 } });
    expect(blingFetch.mock.calls[1][1]).toMatchObject({ query: { pagina: 2, limite: 100 } });
  });

  it("para na primeira pagina se ela ja vier incompleta", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "S1" }] } });
    const products = await listBlingProducts("proj1");
    expect(products).toHaveLength(1);
    expect(blingFetch).toHaveBeenCalledTimes(1);
  });

  it("lanca erro se uma pagina falhar", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 500, body: {} });
    await expect(listBlingProducts("proj1")).rejects.toThrow(/Falha ao listar/);
  });
});

describe("getBlingProductDetail", () => {
  it("retorna o corpo data em sucesso", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 5, codigo: "X" } } });
    const detail = await getBlingProductDetail(5, "proj1");
    expect(detail).toMatchObject({ id: 5, codigo: "X" });
    expect(blingFetch).toHaveBeenCalledWith("/produtos/5", {}, "proj1");
  });

  it("retorna null em falha", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 404, body: {} });
    expect(await getBlingProductDetail(5, "proj1")).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham (módulo não existe)**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: FAIL com "Cannot find module '@/lib/bling-import'" (ou similar).

- [ ] **Step 3: Implementar `listBlingProducts` e `getBlingProductDetail`**

Criar `lib/bling-import.ts`:

```typescript
import { blingFetch } from "@/lib/bling-client";

const PAGE_SIZE = 100;

export interface BlingProductSummary {
  id: number;
  codigo?: string;
  nome?: string;
}

// Lista TODOS os produtos ativos do Bling do projeto, paginando ate a ultima
// pagina (Bling devolve no maximo 100 por pagina). Erro numa pagina interrompe
// a listagem - o chamador (importBlingProducts) decide como reportar.
export async function listBlingProducts(projectId: string): Promise<BlingProductSummary[]> {
  const all: BlingProductSummary[] = [];
  let pagina = 1;
  for (;;) {
    const res = await blingFetch<{ data?: BlingProductSummary[] }>("/produtos", { query: { pagina, limite: PAGE_SIZE } }, projectId);
    if (!res.ok) throw new Error(`Falha ao listar produtos do Bling (HTTP ${res.status}).`);
    const page = res.body?.data || [];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    pagina += 1;
  }
  return all;
}

export interface BlingVariationDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  precoCusto?: number;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  variacao?: { nome?: string };
}

export interface BlingProductDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  precoCusto?: number;
  gtin?: string;
  marca?: string;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  tributacao?: { ncm?: string };
  variacoes?: BlingVariationDetail[];
}

// So o detalhe (GET /produtos/{id}) traz precoCusto e variacoes - a listagem
// (GET /produtos) so traz id/codigo/nome. Por isso a importacao busca o
// detalhe de cada item da listagem.
export async function getBlingProductDetail(blingId: number, projectId: string): Promise<BlingProductDetail | null> {
  const res = await blingFetch<{ data?: BlingProductDetail }>(`/produtos/${blingId}`, {}, projectId);
  if (!res.ok) return null;
  return res.body?.data ?? null;
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "feat(bling): leitura paginada de produtos do Bling"
```

---

## Task 3: `lib/bling-import.ts` — mapeamento Bling → ProductReview

**Files:**
- Modify: `lib/bling-import.ts`
- Test: `tests/bling-import.test.ts`

**Interfaces:**
- Consumes: `BlingProductDetail`, `BlingVariationDetail` (Task 2).
- Produces:
  - `mapBlingProductToReview(detail: BlingProductDetail): MappedProduct`
  - Tipos `MappedProduct { blingProductId, sku?, originalName, price?, cost?, stock?, gtin?, ncm?, brand?, variations: MappedVariation[] }`
  - Tipo `MappedVariation { blingProductId, sku?, originalName, price?, cost?, stock? }` (usados pela Task 4).

**Nota de implementação:** os nomes de campo (`precoCusto`, `estoque.saldoFisicoTotal`, `tributacao.ncm`) seguem o schema documentado da API v3 do Bling e o padrão já usado no envio (`lib/bling-api-export.ts`, que grava nesses mesmos campos). Ao testar manualmente contra uma conta Bling real (Task 6), confirme se `precoCusto` e `estoque.saldoFisicoTotal` vêm preenchidos como esperado — se o nome do campo divergir, ajuste aqui (mapeamento isolado nesta função pura, fácil de corrigir sem tocar no resto).

- [ ] **Step 1: Escrever os testes de mapeamento**

Adicionar em `tests/bling-import.test.ts` (mesmo arquivo, novo `describe`):

```typescript
import { mapBlingProductToReview } from "@/lib/bling-import";

describe("mapBlingProductToReview", () => {
  it("mapeia campos basicos do produto", () => {
    const mapped = mapBlingProductToReview({
      id: 123,
      codigo: "SKU1",
      nome: "Produto Teste",
      preco: 99.9,
      precoCusto: 40,
      gtin: "789",
      marca: "MarcaX",
      tributacao: { ncm: "1234.56.78" },
      estoque: { saldoFisicoTotal: 10 }
    });

    expect(mapped).toMatchObject({
      blingProductId: "123",
      sku: "SKU1",
      originalName: "Produto Teste",
      price: 99.9,
      cost: 40,
      gtin: "789",
      ncm: "1234.56.78",
      brand: "MarcaX",
      stock: 10
    });
    expect(mapped.variations).toEqual([]);
  });

  it("custo ausente mapeia cost=undefined (nao 0 nem null)", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N" });
    expect(mapped.cost).toBeUndefined();
  });

  it("nome ausente cai pro codigo, depois pro id", () => {
    expect(mapBlingProductToReview({ id: 1, codigo: "S1" }).originalName).toBe("S1");
    expect(mapBlingProductToReview({ id: 7 }).originalName).toBe("Produto Bling 7");
  });

  it("mapeia variacoes com seu proprio blingProductId e nome combinado", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Camiseta",
      variacoes: [
        { id: 11, codigo: "PAI-P", precoCusto: 20, variacao: { nome: "P" } },
        { id: 12, codigo: "PAI-M", precoCusto: 22, variacao: { nome: "M" } }
      ]
    });

    expect(mapped.variations).toHaveLength(2);
    expect(mapped.variations[0]).toMatchObject({ blingProductId: "11", sku: "PAI-P", originalName: "Camiseta - P", cost: 20 });
    expect(mapped.variations[1]).toMatchObject({ blingProductId: "12", sku: "PAI-M", originalName: "Camiseta - M", cost: 22 });
  });

  it("estoque usa saldoVirtualTotal quando saldoFisicoTotal nao vem", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N", estoque: { saldoVirtualTotal: 5.7 } });
    expect(mapped.stock).toBe(6);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: FAIL — `mapBlingProductToReview` não existe ainda.

- [ ] **Step 3: Implementar `mapBlingProductToReview`**

Adicionar ao final de `lib/bling-import.ts`:

```typescript
export interface MappedVariation {
  blingProductId: string;
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
}

export interface MappedProduct {
  blingProductId: string;
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
  variations: MappedVariation[];
}

function stockOf(estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number }): number | undefined {
  const value = estoque?.saldoFisicoTotal ?? estoque?.saldoVirtualTotal;
  return typeof value === "number" ? Math.round(value) : undefined;
}

// Converte o detalhe cru do Bling pro shape que o ProductReview entende. Funcao
// pura (sem I/O) - facil de testar e de ajustar se o schema real do Bling
// divergir do documentado (ver nota de implementacao no plano).
export function mapBlingProductToReview(detail: BlingProductDetail): MappedProduct {
  return {
    blingProductId: String(detail.id),
    sku: detail.codigo || undefined,
    originalName: detail.nome || detail.codigo || `Produto Bling ${detail.id}`,
    price: typeof detail.preco === "number" ? detail.preco : undefined,
    cost: typeof detail.precoCusto === "number" ? detail.precoCusto : undefined,
    stock: stockOf(detail.estoque),
    gtin: detail.gtin || undefined,
    ncm: detail.tributacao?.ncm || undefined,
    brand: detail.marca || undefined,
    variations: (detail.variacoes || []).map((v) => ({
      blingProductId: String(v.id),
      sku: v.codigo || undefined,
      originalName: v.variacao?.nome ? `${detail.nome || ""} - ${v.variacao.nome}`.trim() : v.nome || v.codigo || `Variacao ${v.id}`,
      price: typeof v.preco === "number" ? v.preco : undefined,
      cost: typeof v.precoCusto === "number" ? v.precoCusto : undefined,
      stock: stockOf(v.estoque)
    }))
  };
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (10 testes no total).

- [ ] **Step 5: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "feat(bling): mapeia detalhe do produto Bling para ProductReview"
```

---

## Task 4: `lib/bling-import.ts` — upsert no banco (matching + orquestração)

**Files:**
- Modify: `lib/bling-import.ts`
- Test: `tests/bling-import.test.ts`

**Interfaces:**
- Consumes: `listBlingProducts`, `getBlingProductDetail`, `mapBlingProductToReview`, `MappedProduct`, `MappedVariation` (Tasks 2-3). `prisma.productReview.{findFirst,update,create}` (Prisma Client).
- Produces:
  - `importBlingProducts(projectId: string): Promise<ImportSummary>`
  - Tipo `ImportSummary { created: number; updated: number; skipped: number; errors: Array<{ name: string; error: string }> }` (usado pela Task 5).

- [ ] **Step 1: Escrever os testes de upsert e orquestração**

Adicionar em `tests/bling-import.test.ts`, no topo do arquivo (junto aos outros mocks) adicionar o mock do Prisma:

```typescript
const { findFirst, update, create } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  create: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findFirst, update, create } } }));
```

E no `beforeEach` existente, adicionar:

```typescript
  findFirst.mockReset();
  update.mockReset();
  create.mockReset();
```

Novo `describe` ao final do arquivo:

```typescript
import { importBlingProducts } from "@/lib/bling-import";

describe("importBlingProducts", () => {
  it("cria produto novo (sem match existente)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 1, codigo: "NEW1", nome: "Novo", preco: 10, precoCusto: 5 } } });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 1, updated: 0, skipped: 0, errors: [] });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({
      sku: "NEW1",
      cost: 5,
      blingProductId: "1",
      rowId: "bling-1",
      status: "pending_review",
      projectId: "proj1"
    });
  });

  it("atualiza produto existente casado por blingProductId, preservando curadoria de IA", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 1, codigo: "SKU1", nome: "Existente", precoCusto: 33 } } });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 0, updated: 1, skipped: 0, errors: [] });
    expect(update).toHaveBeenCalledTimes(1);
    const [args] = update.mock.calls[0];
    expect(args.where).toEqual({ id: "pr1" });
    expect(args.data.cost).toBe(33);
    expect(JSON.parse(args.data.rawSpreadsheetData)).toMatchObject({ Outro: "valor", Custo: 33 });
    expect(args.data).not.toHaveProperty("status");
    expect(args.data).not.toHaveProperty("aiGenerations");
  });

  it("casa por SKU quando ainda nao ha blingProductId gravado (produto veio de planilha)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 9, codigo: "PLAN1", nome: "Da planilha" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 9, codigo: "PLAN1", nome: "Da planilha" } } });
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "pr2", sku: "PLAN1", blingProductId: null, rawSpreadsheetData: null });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.updated).toBe(1);
    expect(findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { projectId: "proj1", blingProductId: "9" } }));
    expect(findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { projectId: "proj1", sku: "PLAN1" } }));
  });

  it("pula produto sem codigo/SKU (nao busca detalhe, nao cria)", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "", nome: "Sem sku" }] } });

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 0, updated: 0, skipped: 1, errors: [] });
    expect(blingFetch).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it("registra erro do item que falhou e continua os demais", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "A", nome: "A" }, { id: 2, codigo: "B", nome: "B" }] } })
      .mockResolvedValueOnce({ ok: false, status: 500, body: {} })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 2, codigo: "B", nome: "B" } } });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0].name).toBe("A");
  });

  it("importa variacoes vinculadas ao SKU do pai, com rowId proprio", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "PAI-P", variacao: { nome: "P" } }] } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][0].data).toMatchObject({ sku: "PAI-P", relationType: "variation", parentSku: "PAI", rowId: "bling-11" });
  });

  it("pula variacao sem codigo/SKU mas importa o pai", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "", variacao: { nome: "P" } }] } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 1, updated: 0, skipped: 1, errors: [] });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: FAIL — `importBlingProducts` não existe ainda.

- [ ] **Step 3: Implementar o matching, o upsert e o orquestrador**

Adicionar ao final de `lib/bling-import.ts` (o import de `prisma` e `toJsonString`/`fromJsonString` vai no topo do arquivo, junto ao import de `blingFetch`):

Topo do arquivo (ajustar imports existentes):

```typescript
import { blingFetch } from "@/lib/bling-client";
import { prisma } from "@/lib/prisma";
import { toJsonString, fromJsonString } from "@/lib/json";
```

Resto ao final do arquivo:

```typescript
interface ProductReviewMatch {
  id: string;
  sku: string | null;
  blingProductId: string | null;
  rawSpreadsheetData: string | null;
}

// Acha o ProductReview existente deste produto Bling no projeto: por
// blingProductId (produto ja exportado antes) e, na ausencia, por sku
// (importado via planilha, nunca exportado). NUNCA casa por rowId - rowId vem
// da planilha de origem e nao tem relacao com o codigo do Bling.
async function findMatchingProductReview(projectId: string, blingProductId: string, sku?: string): Promise<ProductReviewMatch | null> {
  const byBlingId = await prisma.productReview.findFirst({
    where: { projectId, blingProductId },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true }
  });
  if (byBlingId) return byBlingId;
  if (!sku) return null;
  return prisma.productReview.findFirst({
    where: { projectId, sku },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true }
  });
}

// Mescla o custo vindo do Bling na chave "Custo" do rawSpreadsheetData,
// preservando as demais chaves (planilha original) - e a chave que
// lib/pricing-engine.ts e generate-ml-prices/route.ts ja leem hoje.
function mergeCostIntoRawSpreadsheetData(existingRaw: string | null, cost: number | undefined): string | null {
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (cost !== undefined) data.Custo = cost;
  return Object.keys(data).length ? toJsonString(data) : existingRaw;
}

export type ImportAction = "created" | "updated";
export interface ImportItemResult {
  action: ImportAction;
  name: string;
  sku?: string;
}

interface UpsertInput {
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
}

// Cria ou atualiza UM ProductReview (produto pai ou variacao) a partir do
// produto/variacao mapeado. Em UPDATE so mexe nos campos "de fonte Bling" -
// nunca em titulo/descricao de IA, imagens ou status de curadoria (essas
// chaves simplesmente nao aparecem no objeto `data` do update).
async function upsertOne(projectId: string, blingProductId: string, data: UpsertInput, parentSku?: string): Promise<ImportItemResult> {
  const existing = await findMatchingProductReview(projectId, blingProductId, data.sku);
  const shared = {
    sku: data.sku ?? null,
    originalName: data.originalName,
    price: data.price ?? null,
    cost: data.cost ?? null,
    stock: data.stock ?? null,
    gtin: data.gtin ?? null,
    ncm: data.ncm ?? null,
    brand: data.brand ?? null,
    blingProductId,
    ...(parentSku ? { relationType: "variation" as const, parentSku } : {})
  };

  if (existing) {
    await prisma.productReview.update({
      where: { id: existing.id },
      data: { ...shared, rawSpreadsheetData: mergeCostIntoRawSpreadsheetData(existing.rawSpreadsheetData, data.cost) }
    });
    return { action: "updated", name: data.originalName, sku: data.sku };
  }

  await prisma.productReview.create({
    data: {
      ...shared,
      rowId: `bling-${blingProductId}`,
      status: "pending_review",
      projectId,
      rawSpreadsheetData: data.cost !== undefined ? toJsonString({ Custo: data.cost }) : null
    }
  });
  return { action: "created", name: data.originalName, sku: data.sku };
}

export interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ name: string; error: string }>;
}

// Importa TODOS os produtos do Bling do projeto para ProductReview. Continua
// mesmo se um item falhar (erro vai pro resumo); produto sem codigo/SKU e
// pulado (mesma exigencia do export - ver lib/bling-api-export.ts).
export async function importBlingProducts(projectId: string): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };
  const products = await listBlingProducts(projectId);

  for (const item of products) {
    if (!item.codigo) {
      summary.skipped += 1;
      continue;
    }
    try {
      const detail = await getBlingProductDetail(item.id, projectId);
      if (!detail) {
        summary.errors.push({ name: item.nome || item.codigo, error: "Falha ao buscar detalhe do produto." });
        continue;
      }
      const mapped = mapBlingProductToReview(detail);
      const parentResult = await upsertOne(projectId, mapped.blingProductId, mapped);
      if (parentResult.action === "created") summary.created += 1;
      else summary.updated += 1;

      for (const variation of mapped.variations) {
        if (!variation.sku) {
          summary.skipped += 1;
          continue;
        }
        const childResult = await upsertOne(projectId, variation.blingProductId, variation, mapped.sku);
        if (childResult.action === "created") summary.created += 1;
        else summary.updated += 1;
      }
    } catch (error) {
      summary.errors.push({ name: item.nome || item.codigo || String(item.id), error: error instanceof Error ? error.message : "Falha desconhecida." });
    }
  }

  return summary;
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (17 testes no total).

- [ ] **Step 5: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "feat(bling): upsert de produtos importados por blingProductId/sku"
```

---

## Task 5: Rota `app/api/import/bling/route.ts`

**Files:**
- Create: `app/api/import/bling/route.ts`
- Test: `tests/bling-import-route.test.ts`

**Interfaces:**
- Consumes: `getBlingConnectionStatus(projectId): Promise<{connected: boolean, ...}>` (`lib/bling-client.ts`), `listBlingProducts`, `importBlingProducts` (Tasks 2/4), `getSessionUser()` (`lib/session.ts`), `getCurrentProject(user)` (`lib/project-context.ts`), `normalizeErp(erp)` (`lib/erp.ts`).
- Produces: `GET /api/import/bling` → `{ ok, connected, count }`; `POST /api/import/bling` → `{ ok, created, updated, skipped, errors }` (contrato consumido pela Task 6, `BlingImportButton`).

- [ ] **Step 1: Escrever os testes da rota**

Criar `tests/bling-import-route.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn() }));
vi.mock("@/lib/bling-import", () => ({ listBlingProducts: vi.fn(), importBlingProducts: vi.fn() }));

import { GET, POST } from "@/app/api/import/bling/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { listBlingProducts, importBlingProducts } from "@/lib/bling-import";

const usuario = { id: "u1", role: "operador", email: "robo@exemplo" };
const projetoBling = { id: "proj1", ownerId: "u1", erp: "bling" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  vi.mocked(getBlingConnectionStatus).mockReset();
  vi.mocked(listBlingProducts).mockReset();
  vi.mocked(importBlingProducts).mockReset();
});

describe("GET /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(400);
  });

  it("nao conectado: count=0 sem consultar o Bling", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false, count: 0 });
    expect(listBlingProducts).not.toHaveBeenCalled();
  });

  it("conectado: retorna a contagem de produtos do Bling", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(listBlingProducts).mockResolvedValue([{ id: 1 }, { id: 2 }] as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: true, count: 2 });
  });

  it("conectado mas o Bling falha ao listar: count=null com o erro exposto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(listBlingProducts).mockRejectedValue(new Error("Falha ao listar produtos do Bling (HTTP 500)."));
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: true, count: null });
    expect(data.error).toMatch(/Falha ao listar/);
  });
});

describe("POST /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await POST();
    expect(res.status).toBe(400);
  });

  it("projeto nao-Bling: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue({ ...projetoBling, erp: "olist" } as any);
    const res = await POST();
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("nao conectado: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await POST();
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("importa e devolve o resumo", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({ created: 2, updated: 1, skipped: 0, errors: [] });
    const res = await POST();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, created: 2, updated: 1, skipped: 0, errors: [] });
  });

  it("importBlingProducts lanca: 500 com a mensagem de erro", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockRejectedValue(new Error("boom"));
    const res = await POST();
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data).toMatchObject({ ok: false, error: "boom" });
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/bling-import-route.test.ts`
Expected: FAIL — `@/app/api/import/bling/route` não existe ainda.

- [ ] **Step 3: Implementar a rota**

Criar `app/api/import/bling/route.ts`:

```typescript
import { NextResponse } from "next/server";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { importBlingProducts, listBlingProducts } from "@/lib/bling-import";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { normalizeErp } from "@/lib/erp";

export const dynamic = "force-dynamic";

// Status da conexao Bling do projeto + quantos produtos existem la para importar.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const connection = await getBlingConnectionStatus(project.id);
  if (!connection.connected) {
    return NextResponse.json({ ok: true, connected: false, count: 0 });
  }
  try {
    const products = await listBlingProducts(project.id);
    return NextResponse.json({ ok: true, connected: true, count: products.length });
  } catch (error) {
    return NextResponse.json({ ok: true, connected: true, count: null, error: error instanceof Error ? error.message : "Falha ao consultar o Bling." });
  }
}

// Importa TODOS os produtos do Bling do projeto para ProductReview (upsert por
// blingProductId/sku - ver lib/bling-import.ts).
export async function POST() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
  if (normalizeErp(project.erp) !== "bling") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Bling." }, { status: 409 });
  }
  const connection = await getBlingConnectionStatus(project.id);
  if (!connection.connected) {
    return NextResponse.json({ ok: false, error: "Conecte o Bling antes de importar." }, { status: 409 });
  }

  try {
    const summary = await importBlingProducts(project.id);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao importar do Bling." }, { status: 500 });
  }
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import-route.test.ts`
Expected: PASS (8 testes).

- [ ] **Step 5: Rodar a suíte inteira (garantir zero regressão)**

Run: `npm test`
Expected: PASS em todos os arquivos (inclusive os `bling-*.test.ts` pré-existentes).

- [ ] **Step 6: Commit**

```bash
git add app/api/import/bling/route.ts tests/bling-import-route.test.ts
git commit -m "feat(bling): rota GET/POST /api/import/bling"
```

---

## Task 6: Botão "Importar do Bling" na UI

**Files:**
- Create: `components/BlingImportButton.tsx`
- Modify: `app/bling/page.tsx`

**Interfaces:**
- Consumes: `GET /api/import/bling` → `{ ok, connected, count }`; `POST /api/import/bling` → `{ ok, created, updated, skipped, errors }` (Task 5).

- [ ] **Step 1: Criar o componente**

Criar `components/BlingImportButton.tsx`:

```tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui";

interface Status {
  connected: boolean;
  count: number | null;
}

// Puxa os produtos da conta Bling conectada pra dentro do projeto: cria os
// novos e ATUALIZA os existentes por blingProductId/SKU, inclusive o custo
// (alimenta a aba de Precificacao). Uma unica chamada importa tudo - o
// servidor pagina e faz upsert produto a produto (ver app/api/import/bling).
export function BlingImportButton() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function refresh() {
    try {
      const res = await fetch("/api/import/bling");
      const data = await res.json();
      if (res.ok && data.ok) setStatus({ connected: Boolean(data.connected), count: data.count ?? null });
    } catch {
      setStatus({ connected: false, count: null });
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function run() {
    if (!status?.connected) return;
    const ok = window.confirm(
      status.count != null
        ? `Importar ${status.count} produto(s) do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo.`
        : "Importar produtos do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo."
    );
    if (!ok) return;

    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/import/bling", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      const errorNote = data.errors?.length ? ` · ${data.errors.length} com erro` : "";
      setMessage({
        type: "ok",
        text: `Importado ✔ — ${data.created} criado(s), ${data.updated} atualizado(s)${data.skipped ? `, ${data.skipped} pulado(s)` : ""}${errorNote}.`
      });
      router.refresh();
      await refresh();
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Falha ao importar." });
    } finally {
      setRunning(false);
    }
  }

  if (!status?.connected) return null;

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" onClick={run} disabled={running}>
        {running ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        Importar do Bling {status.count != null ? `(${status.count})` : ""}
      </Button>
      <p className="text-xs" style={{ color: "var(--muted)" }}>Cria/atualiza produtos por SKU, inclusive o custo (alimenta a Precificação).</p>
      {message && (
        <p className="text-xs font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Adicionar o botão na página do Bling**

Em `app/bling/page.tsx`, adicionar o import e renderizar o botão abaixo do `BlingProjectPanel`:

```typescript
import { BlingImportButton } from "@/components/BlingImportButton";
```

E trocar:

```tsx
      <div className="max-w-2xl">
        <BlingProjectPanel showOwnApp />
      </div>
```

por:

```tsx
      <div className="max-w-2xl space-y-4">
        <BlingProjectPanel showOwnApp />
        <BlingImportButton />
      </div>
```

- [ ] **Step 3: Checar tipos e lint**

Run: `npx tsc --noEmit -p . 2>&1 | grep -i "BlingImportButton\|app/bling/page" || echo "sem erros novos"`
Expected: `sem erros novos` (ou nenhuma linha referenciando os dois arquivos).

Run: `npm run lint`
Expected: sem novos erros/warnings nos dois arquivos tocados.

- [ ] **Step 4: Testar manualmente no navegador**

Run: `npm run dev` (em background) e abrir `http://localhost:3000/bling` com um projeto Bling **conectado**.
Verificar:
- Botão "Importar do Bling (N)" aparece com a contagem correta de produtos da conta Bling.
- Clicar → confirma no `window.confirm` → roda → mensagem final mostra criados/atualizados/pulados.
- Reabrir a aba de Precificação (`/precificacao`) do mesmo projeto e confirmar que os produtos importados aparecem com custo preenchido (não "sem custo").
- Rodar a importação uma segunda vez e confirmar que os mesmos produtos aparecem como "atualizado" (não duplicam).
- Com o projeto **desconectado** do Bling, confirmar que o botão não aparece.

Encerrar o `npm run dev` ao final.

- [ ] **Step 5: Commit**

```bash
git add components/BlingImportButton.tsx app/bling/page.tsx
git commit -m "feat(bling): botao Importar do Bling na pagina do projeto"
```

---

## Task 7: Verificação final

**Files:** nenhum (task de checagem).

- [ ] **Step 1: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos PASS, incluindo `tests/bling-import.test.ts` (17 testes) e `tests/bling-import-route.test.ts` (8 testes).

- [ ] **Step 2: Confirmar a migration aplicada no banco de desenvolvimento**

Run: `npx prisma migrate status`
Expected: "Database schema is up to date!" (a migration `20260724120000_add_product_review_cost` aparece como aplicada).

- [ ] **Step 3: Revisar o diff final**

Run: `git log --oneline docs/superpowers/specs/2026-07-24-importar-produtos-bling-design.md..HEAD` e `git diff main --stat` (ajustar `main` se o trabalho não foi feito direto nela)
Expected: só os arquivos das Tasks 1-6 (schema, migration, `lib/bling-import.ts`, `app/api/import/bling/route.ts`, `components/BlingImportButton.tsx`, `app/bling/page.tsx`, os 2 arquivos de teste).
