# Custo, peso e medidas na planilha editável e no CSV — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar custo, peso líquido, peso bruto, largura, altura e profundidade na tabela editável de Produtos e no CSV (exportar + "Atualizar pela planilha"), reaproveitando a infraestrutura que já existe (a rota de edição célula-a-célula já suporta todos os 6 campos; peso/medidas já existem no CSV — só custo falta em tudo).

**Architecture:** Peso/medidas já vivem dentro do JSON `ProductReview.rawSpreadsheetData` e já fazem o round-trip completo no CSV — nenhuma mudança nesses campos no CSV. Custo é o único campo genuinamente novo: vive na coluna real `ProductReview.cost`, precisa ser lido na exportação, escrito na importação (produto novo e produto atualizado por SKU) e, quando muda um produto já existente, invalidar `MarketplacePriceApproval` aprovadas — mesmo efeito colateral que a edição célula-a-célula (`sheet-data/route.ts`) já implementa hoje. A tabela editável ganha 6 colunas novas só no front-end: a rota que salva já aceita todos os campos.

**Tech Stack:** Next.js App Router, Prisma/Postgres, Vitest.

## Global Constraints

- pt-BR em toda mensagem de erro/UI/comentário de código.
- Campos de dinheiro em texto de CSV/planilha usam vírgula decimal (padrão BR); `parseBrazilianNumber`/`String(n).replace(".", ",")` já são o padrão do resto do arquivo — não inventar outro formatador.
- "Custo" vira coluna **obrigatória** no CSV (mesmo padrão de peso/medidas hoje: cabeçalho precisa existir, célula pode vir vazia) — decisão já confirmada com o usuário no spec.
- Quando o custo de um produto **existente** muda via importação, invalidar `MarketplacePriceApproval` com `status: "approved"` desse produto (`status: "stale"`, `invalidatedAt: new Date()`) — mesmo comportamento que `sheet-data/route.ts` já tem pra edição manual.
- Testes leves: só a lógica pura/crítica de cada task, seguindo o padrão de teste já usado em `tests/sheet-csv.test.ts` e `tests/product-sheet-data-route.test.ts`. Sem teste de componente `.tsx` dedicado (sem infraestrutura de teste de componente React no repo).
- Nunca commitar sem rodar a suíte de testes + `tsc --noEmit` antes.

---

### Task 1: CSV export — coluna "Custo"

**Files:**
- Modify: `lib/spreadsheet.ts`
- Modify: `lib/sheet-csv.ts`
- Modify: `app/api/products/sheet-export/route.ts`
- Test: `tests/sheet-csv.test.ts`

**Interfaces:**
- Produces: `REQUIRED_SPREADSHEET_COLUMNS` ganha `"Custo"` (usado por Task 2/4 via `validateSpreadsheetColumns`). `ExportProductRow` ganha `cost: number | null`.

- [ ] **Step 1: Escrever o teste (deve falhar)**

Em `tests/sheet-csv.test.ts`, adicione `cost: 15.5` ao objeto `prod()` (linha 5-17, junto dos outros campos):

```ts
const prod = (over: Partial<ExportProductRow> = {}): ExportProductRow => ({
  sku: "100",
  originalName: "Faca Chef",
  ncm: "82119100",
  price: 49.9,
  stock: 12,
  cost: 15.5,
  gtin: "7891234567890",
  brand: "Tramontina",
  relationType: "simple",
  productType: null,
  rawSpreadsheetData: JSON.stringify({ Largura: "10", Altura: "3", Profundidade: "35", PesoLiquido: "0,3", DescricaoCliente: "Aço inox", LinkAnuncio: "http://x" }),
  ...over
});
```

Adicione dentro de `describe("productToCsvRow", ...)`, depois do teste existente:

```ts
  it("le Custo do campo real do produto, com virgula decimal", () => {
    const r = productToCsvRow(prod());
    expect(r["Custo"]).toBe("15,5");
  });

  it("Custo nulo cai no fallback do rawSpreadsheetData (Custo/custo)", () => {
    const r = productToCsvRow(prod({ cost: null, rawSpreadsheetData: JSON.stringify({ custo: "8,90" }) }));
    expect(r["Custo"]).toBe("8,90");
  });
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/sheet-csv.test.ts`
Expected: FAIL (`Object literal may only specify known properties` no TS, ou `r["Custo"]` undefined — a coluna ainda não existe).

- [ ] **Step 3: Adicionar "Custo" em `REQUIRED_SPREADSHEET_COLUMNS`**

Em `lib/spreadsheet.ts`, insira `"Custo"` logo depois de `"Estoque"` (linha 7):

```ts
export const REQUIRED_SPREADSHEET_COLUMNS = [
  "Tipo de Produto",
  "Código SKU",
  "Nome do Produto",
  "NCM",
  "Unidade",
  "Preço",
  "Estoque",
  "Custo",
  "Peso líquido (Kg)",
  "Peso bruto (Kg)",
  "GTIN/EAN (Código de Barras)",
  "Largura do Produto Embalado(cm)",
  "Altura do Produto Embalado(cm)",
  "Profundidade do produto Embalado(cm)",
  "Marca do produto",
  "Principais informações do produto",
  "LinkAnuncio"
];
```

- [ ] **Step 4: Adicionar `cost` em `ExportProductRow` e `productToCsvRow`**

Em `lib/sheet-csv.ts`, adicione `cost: number | null;` ao tipo `ExportProductRow` (depois de `stock: number | null;`):

```ts
export type ExportProductRow = {
  sku: string | null;
  originalName: string;
  ncm: string | null;
  price: number | null;
  stock: number | null;
  cost: number | null;
  gtin: string | null;
  brand: string | null;
  relationType: string | null;
  productType: string | null;
  rawSpreadsheetData: string | null;
};
```

Adicione a linha `Custo` em `productToCsvRow()`, logo depois de `Estoque` (mesmo padrão de `Preço`: campo real primeiro, fallback pro JSON antigo):

```ts
    Estoque: p.stock != null ? String(p.stock) : firstNonEmpty(s.Estoque),
    Custo: p.cost != null ? String(p.cost).replace(".", ",") : firstNonEmpty(s.Custo, s.custo, s["Custo (R$)"]),
```

- [ ] **Step 5: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/sheet-csv.test.ts`
Expected: PASS (todos, incluindo os 2 novos).

- [ ] **Step 6: Selecionar `cost` na rota de exportação**

Em `app/api/products/sheet-export/route.ts`, adicione `cost: true` ao `select` (dentro de `prisma.productReview.findMany`):

```ts
    select: {
      sku: true, originalName: true, ncm: true, price: true, stock: true, cost: true, gtin: true,
      brand: true, relationType: true, productType: true, rawSpreadsheetData: true
    }
```

- [ ] **Step 7: Typecheck e commit**

Run: `npx tsc --noEmit`
Expected: sem erros.

```bash
git add lib/spreadsheet.ts lib/sheet-csv.ts app/api/products/sheet-export/route.ts tests/sheet-csv.test.ts
git commit -m "feat(planilha): coluna Custo na exportacao do CSV"
```

---

### Task 2: Importação — `normalizeSpreadsheetRow` lê "Custo"

**Files:**
- Modify: `lib/curation-engine.ts`
- Test: Create `tests/curation-engine.test.ts`

**Interfaces:**
- Consumes: nenhuma interface de task anterior.
- Produces: `normalizeSpreadsheetRow(row).Custo: string` — consumida por Task 3 (`ml-import.ts`) e Task 4 (`sheet-sync/route.ts`).

- [ ] **Step 1: Escrever o teste (deve falhar por módulo/campo inexistente)**

Create `tests/curation-engine.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";

describe("normalizeSpreadsheetRow - Custo", () => {
  it("le a coluna Custo da planilha", () => {
    const row = normalizeSpreadsheetRow({ Nome: "Produto X", Custo: "12,90" });
    expect(row.Custo).toBe("12,90");
  });

  it("aceita os aliases custo (minusculo) e 'Custo (R$)'", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X", custo: "5,00" }).Custo).toBe("5,00");
    expect(normalizeSpreadsheetRow({ Nome: "X", "Custo (R$)": "7,00" }).Custo).toBe("7,00");
  });

  it("sem coluna de custo, fica string vazia", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X" }).Custo).toBe("");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/curation-engine.test.ts`
Expected: FAIL (`row.Custo` é `undefined`, não bate com o esperado).

- [ ] **Step 3: Adicionar `Custo` em `normalizeSpreadsheetRow`**

Em `lib/curation-engine.ts`, dentro do objeto retornado por `normalizeSpreadsheetRow` (por volta da linha 22, logo depois da linha `Preço: formatPrice(...)`), adicione:

```ts
    Preço: formatPrice(row.Preço ?? row["Preço"] ?? row.price ?? ""),
    Custo: String(row.Custo ?? row.custo ?? row["Custo (R$)"] ?? ""),
```

Nota: diferente de `Preço`, `Custo` NÃO passa por `formatPrice()` — fica como texto cru da planilha. Isso espelha o padrão já usado pra `Estoque` (também sem formatador aqui) e mantém a conversão pra número num só lugar: `parseBrazilianNumber()`, chamado direto na hora de persistir (Tasks 3 e 4) — mesmo padrão que `sheet-data/route.ts` já usa pro campo `cost`.

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/curation-engine.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck e commit**

Run: `npx tsc --noEmit`

```bash
git add lib/curation-engine.ts tests/curation-engine.test.ts
git commit -m "feat(planilha): normalizeSpreadsheetRow le a coluna Custo"
```

---

### Task 3: Importação — produto NOVO grava `cost`

**Files:**
- Modify: `lib/ml-import.ts`
- Test: Create `tests/ml-import.test.ts`

**Interfaces:**
- Consumes: `normalizeSpreadsheetRow(...).Custo` (Task 2) — indiretamente, via `payload.dados_planilha` (o `sheet` já normalizado que chega em `productDataFromPayload`).
- Produces: `productDataFromPayload(payload).cost: number | null` — efeito observável em `lib/import-row.ts` (usado sem mudança, já espalha `productData` inteiro no `prisma.productReview.upsert`).

- [ ] **Step 1: Escrever o teste (deve falhar)**

Create `tests/ml-import.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { productDataFromPayload } from "@/lib/ml-import";

describe("productDataFromPayload - cost", () => {
  it("grava cost a partir do Custo normalizado da planilha", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X", Custo: "12,90" } });
    expect(data.cost).toBe(12.9);
  });

  it("aceita alias custo (minusculo)", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X", custo: "8,50" } });
    expect(data.cost).toBe(8.5);
  });

  it("sem custo na planilha, fica null", () => {
    const data = productDataFromPayload({ dados_planilha: { Nome: "Produto X" } });
    expect(data.cost).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/ml-import.test.ts`
Expected: FAIL (`data.cost` é `undefined`, não bate com os valores esperados).

- [ ] **Step 3: Adicionar `cost` em `productDataFromPayload`**

Em `lib/ml-import.ts`, dentro do objeto retornado por `productDataFromPayload` (por volta da linha 18, logo depois da linha `price: ...`), adicione:

```ts
    price: parseBrazilianNumber(sheet.Preco ?? sheet["Preço"] ?? sheet.price),
    cost: parseBrazilianNumber(sheet.Custo ?? sheet.custo),
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/ml-import.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck e commit**

Run: `npx tsc --noEmit`

```bash
git add lib/ml-import.ts tests/ml-import.test.ts
git commit -m "feat(planilha): produto novo importado grava o custo"
```

---

### Task 4: Importação — produto EXISTENTE (casado por SKU) grava `cost` e invalida aprovações

**Files:**
- Modify: `app/api/products/sheet-sync/route.ts`
- Test: Create `tests/sheet-sync-route.test.ts`

**Interfaces:**
- Consumes: `normalizeSpreadsheetRow(...).Custo` (Task 2).
- Produces: nenhuma interface nova (rota de execução). Efeito observável: `ProductReview.cost` atualizado; `MarketplacePriceApproval` aprovadas do produto viram `stale` quando o custo muda.

- [ ] **Step 1: Escrever o teste (deve falhar)**

Create `tests/sheet-sync-route.test.ts` (mock de Prisma no mesmo padrão de `tests/product-sheet-data-route.test.ts`):

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn(() => false) }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/import-row", () => ({ importRow: vi.fn() }));

const {
  productReviewFindMany,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/sheet-sync/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", name: "Projeto" };

const REQUIRED_ROW = {
  "Tipo de Produto": "Simples", "Código SKU": "100", "Nome do Produto": "Produto X", NCM: "1234",
  Unidade: "Un", "Preço": "50,00", Estoque: "10", Custo: "30,00", "Peso líquido (Kg)": "1",
  "Peso bruto (Kg)": "1", "GTIN/EAN (Código de Barras)": "", "Largura do Produto Embalado(cm)": "10",
  "Altura do Produto Embalado(cm)": "10", "Profundidade do produto Embalado(cm)": "10",
  "Marca do produto": "", "Principais informações do produto": "", LinkAnuncio: ""
};

function request(rows: Record<string, unknown>[]) {
  return new Request("http://localhost/api/products/sheet-sync", {
    method: "POST",
    body: JSON.stringify({ rows })
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  productReviewFindMany.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
});

describe("POST /api/products/sheet-sync - custo do produto existente", () => {
  it("custo mudou -> grava cost novo e invalida aprovacoes aprovadas", async () => {
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "100", cost: 20, rawSpreadsheetData: null }]);

    await POST(request([REQUIRED_ROW]));

    expect(productReviewUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "review-1" },
        data: expect.objectContaining({ cost: 30 })
      })
    );
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes", async () => {
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "100", cost: 30, rawSpreadsheetData: null }]);

    await POST(request([REQUIRED_ROW]));

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/sheet-sync-route.test.ts`
Expected: FAIL (`cost` não está no `data` do update; `approvalUpdateMany`/`$transaction` nunca são chamados hoje nessa rota).

- [ ] **Step 3: Atualizar `existing`/`bySku` pra carregar e comparar `cost`**

Em `app/api/products/sheet-sync/route.ts`, no `select` de `existing` (por volta da linha 30):

```ts
  const existing = await prisma.productReview.findMany({
    where: { projectId: project.id },
    select: { id: true, sku: true, cost: true, rawSpreadsheetData: true }
  });
  const bySku = new Map<string, { id: string; cost: number | null; rawSpreadsheetData: string | null }>();
  for (const p of existing) {
    const s = (p.sku ?? "").trim();
    if (s && !bySku.has(s)) bySku.set(s, { id: p.id, cost: p.cost, rawSpreadsheetData: p.rawSpreadsheetData });
  }
```

- [ ] **Step 4: Adicionar `Custo` no espelho JSON, calcular `costChanged` e envolver em `$transaction`**

Substitua o bloco `if (match) { try { ... } }` (por volta das linhas 43-67) por:

```ts
    if (match) {
      try {
        // Atualiza os campos do produto + espelha no rawSpreadsheetData (usado pelo
        // export Bling/Olist para pesos/medidas/descricao).
        const sheet = fromJsonString<Record<string, unknown>>(match.rawSpreadsheetData, {});
        sheet.Nome = norm.Nome;
        sheet.Codigo = norm.Codigo;
        sheet.GTIN = norm.GTIN;
        sheet.Marca = norm.Marca;
        sheet.NCM = norm.NCM;
        sheet["Preço"] = norm["Preço"];
        sheet.Estoque = norm.Estoque;
        sheet.Custo = norm.Custo;
        sheet.PesoLiquido = norm.PesoLiquido;
        sheet.PesoBruto = norm.PesoBruto;
        sheet.Largura = norm.Largura;
        sheet.Altura = norm.Altura;
        sheet.Profundidade = norm.Profundidade;
        sheet.DescricaoCliente = norm.DescricaoCliente;
        sheet.Grupo = norm.Grupo;

        // Custo e o unico campo que precisa invalidar aprovacoes de preco aprovadas
        // (foram calculadas com o custo antigo) - mesmo efeito colateral que a
        // edicao manual celula-a-celula (sheet-data/route.ts) ja tem.
        const newCost = parseBrazilianNumber(norm.Custo);
        const costChanged = match.cost !== newCost;

        await prisma.$transaction(async (database) => {
          await database.productReview.update({
            where: { id: match.id },
            data: {
              originalName: norm.Nome || undefined,
              normalizedName: norm.Nome ? normalizeName(norm.Nome) : undefined,
              sku: norm.Codigo || null,
              gtin: norm.GTIN || null,
              brand: norm.Marca || null,
              ncm: norm.NCM || null,
              price: parseBrazilianNumber(norm["Preço"]),
              stock: parseInteger(norm.Estoque),
              cost: newCost,
              rawSpreadsheetData: toJsonString(sheet)
            }
          });
          if (costChanged) {
            await database.marketplacePriceApproval.updateMany({
              where: { productReviewId: match.id, status: "approved" },
              data: { status: "stale", invalidatedAt: new Date() }
            });
          }
        });
        updated += 1;
        results.push({ ok: true, action: "updated", sku, name: norm.Nome });
      } catch (e) {
        failed += 1;
        results.push({ ok: false, action: "update", sku, name: norm.Nome, error: e instanceof Error ? e.message : "Falha ao atualizar." });
      }
    } else {
```

(A linha `} else {` final já existe no arquivo — só o corpo do `if (match)` muda; o ramo de criação de produto novo, mais abaixo, fica intacto.)

- [ ] **Step 5: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/sheet-sync-route.test.ts`
Expected: PASS.

- [ ] **Step 6: Typecheck e commit**

Run: `npx tsc --noEmit`

```bash
git add app/api/products/sheet-sync/route.ts tests/sheet-sync-route.test.ts
git commit -m "feat(planilha): produto existente atualizado por SKU grava custo e invalida aprovacoes"
```

---

### Task 5: Tabela editável — 6 colunas novas

**Files:**
- Modify: `components/ProductSheetEditor.tsx`
- Modify: `app/products/page.tsx`

**Interfaces:**
- Consumes: `POST /api/products/[id]/sheet-data` (já existente, já aceita `cost`/`pesoLiquido`/`pesoBruto`/`largura`/`altura`/`profundidade` — nenhuma mudança de backend nesta task).

Sem teste automatizado (convenção do repo: sem infraestrutura de teste de componente `.tsx`). Verificação manual no navegador (Task 6).

- [ ] **Step 1: Estender `SheetRow` e `EDITABLE`**

Em `components/ProductSheetEditor.tsx`, troque o tipo `SheetRow` (linhas 11-21):

```ts
export type SheetRow = {
  id: string;
  title: string; // titulo efetivo (titleSeo da IA, ou nome do produto)
  status: string;
  sku: string;
  gtin: string;
  brand: string;
  ncm: string;
  price: string;
  stock: string;
  cost: string;
  pesoLiquido: string;
  pesoBruto: string;
  largura: string;
  altura: string;
  profundidade: string;
};
```

Troque `EDITABLE` (linhas 25-32):

```ts
// Campos editaveis que vao pro POST /api/products/[id]/sheet-data (parcial).
// O "title" e tratado a parte (endpoint /title). "all" no paste = essas 12 colunas.
const EDITABLE: Array<{ key: keyof SheetRow; label: string; w: string }> = [
  { key: "sku", label: "SKU", w: "w-32" },
  { key: "gtin", label: "GTIN", w: "w-40" },
  { key: "brand", label: "Marca", w: "w-36" },
  { key: "ncm", label: "NCM", w: "w-28" },
  { key: "price", label: "Preço", w: "w-24" },
  { key: "stock", label: "Estoque", w: "w-20" },
  { key: "cost", label: "Custo", w: "w-24" },
  { key: "pesoLiquido", label: "Peso líquido", w: "w-24" },
  { key: "pesoBruto", label: "Peso bruto", w: "w-24" },
  { key: "largura", label: "Largura", w: "w-20" },
  { key: "altura", label: "Altura", w: "w-20" },
  { key: "profundidade", label: "Profundidade", w: "w-24" }
];
```

- [ ] **Step 2: Estender a lista de campos numéricos (teclado) e a largura mínima da tabela**

Troque a linha do `inputMode` (por volta da linha 170):

```tsx
                      inputMode={
                        ["price", "stock", "gtin", "cost", "pesoLiquido", "pesoBruto", "largura", "altura", "profundidade"].includes(c.key)
                          ? "numeric"
                          : undefined
                      }
```

Troque `min-w-[1080px]` por `min-w-[1800px]` na `<table>` (linha 129) — 6 colunas a mais precisam de mais espaço antes de começar a rolar:

```tsx
        <table className="w-full min-w-[1800px] border-collapse text-left text-sm">
```

- [ ] **Step 3: Popular os novos campos em `app/products/page.tsx`**

Adicione o import de `fromJsonString` no topo do arquivo (junto dos outros imports de `lib/`):

```tsx
import { fromJsonString } from "@/lib/json";
```

Troque o `products.map(...)` passado pro `ProductSheetEditor` (por volta da linha 64-74):

```tsx
        <ProductSheetEditor
          products={products.map((p) => {
            const sheet = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
            return {
              id: p.id,
              title: p.aiGenerations?.[0]?.titleSeo || p.originalName,
              status: p.status,
              sku: p.sku ?? "",
              gtin: p.gtin ?? "",
              brand: p.brand ?? "",
              ncm: p.ncm ?? "",
              price: p.price != null ? String(p.price).replace(".", ",") : "",
              stock: p.stock != null ? String(p.stock) : "",
              cost: p.cost != null ? String(p.cost).replace(".", ",") : "",
              pesoLiquido: String(sheet.PesoLiquido ?? ""),
              pesoBruto: String(sheet.PesoBruto ?? ""),
              largura: String(sheet.Largura ?? ""),
              altura: String(sheet.Altura ?? ""),
              profundidade: String(sheet.Profundidade ?? "")
            };
          })}
        />
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add components/ProductSheetEditor.tsx app/products/page.tsx
git commit -m "feat(planilha): tabela editavel ganha custo, peso e medidas"
```

---

### Task 6: Verificação final

**Files:** nenhum (só execução + docs).

- [ ] **Step 1: Suíte de testes completa**

Run: `npm test`
Expected: PASS, sem regressão em nenhum arquivo existente. Anote a contagem de arquivos/testes.

- [ ] **Step 2: Typecheck completo**

Run: `npx tsc --noEmit`
Expected: 0 erros.

- [ ] **Step 3: Verificação manual no navegador**

1. `npm run dev`, abra `/products?view=sheet`.
2. Confirme as 6 colunas novas aparecem (Custo, Peso líquido, Peso bruto, Largura, Altura, Profundidade), com rolagem horizontal.
3. Edite o Custo de um produto, clique fora — confirme que salva ("✓ salvo") e que, se esse produto tinha uma aprovação de preço aprovada, ela muda de status (checar em `/precificacao` ou via `prisma studio`).
4. Clique em "Exportar CSV" — abra o arquivo e confirme que a coluna "Custo" está presente e preenchida.
5. Edite o CSV baixado (mude o Custo de uma linha), suba de volta em "Atualizar pela planilha" — confirme que o produto atualiza e (se tinha aprovação aprovada) ela fica `stale`.
6. Tente subir um CSV **antigo** (exportado antes desta mudança, sem coluna "Custo") — confirme que a mensagem de erro de coluna obrigatória ausente aparece (comportamento esperado, documentado no spec).

- [ ] **Step 4: Atualizar `HANDOFF.md`**

Adicione uma entrada no changelog técnico descrevendo a feature, a data do commit, e a contagem de arquivos/testes da suíte completa (Step 1).

- [ ] **Step 5: Atualizar `lib/patch-notes.ts`**

Feature visível ao usuário final (colunas novas na planilha + CSV). Adicione no TOPO do array `PATCH_NOTES`:

```ts
{
  date: "2026-08-17",
  title: "Custo, peso e medidas na planilha de produtos",
  description: "A planilha editável de Produtos e o CSV (exportar/atualizar) agora mostram custo, peso líquido, peso bruto, largura, altura e profundidade — dá pra editar tudo direto, sem precisar abrir cada produto."
},
```

- [ ] **Step 6: Commit final**

```bash
git add HANDOFF.md lib/patch-notes.ts
git commit -m "docs: changelog e novidade de custo/peso/medidas na planilha"
```
