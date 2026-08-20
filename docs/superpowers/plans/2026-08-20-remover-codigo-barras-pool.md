# Remover Código de Barras do Pool Interno Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botão "Remover código" na página do produto que desfaz a atribuição de um código de barras vindo do pool interno e o devolve como disponível pra outro produto usar.

**Architecture:** Nova função `unassignBarcodeFromProduct` em `lib/barcode-assignment.ts` (irmã de `assignBarcodeToProduct`, mesmo padrão de transação), exposta por uma rota nova `POST /api/products/[id]/barcode/unassign` que espelha a rota `assign` já existente. A UI só oferece o botão quando o GTIN do produto é rastreável a um `BarcodePoolCode` (nunca para GTIN real digitado à mão).

**Tech Stack:** Next.js App Router, Prisma/Postgres, Vitest, TypeScript, React (client component).

## Global Constraints

- `BarcodePoolCode` (`prisma/schema.prisma:446-462`) já tem todos os campos necessários — nenhuma migration nesta feature.
- Devolver ao pool só é seguro quando o GTIN foi rastreado via `assignedProductReviewId` — nunca para um GTIN digitado manualmente pelo operador (esses não têm registro no pool).
- Reaproveitar o padrão de acesso já usado em `app/api/products/[id]/barcode/assign/route.ts`: 401 sem sessão, 403 se `isCliente`, 404 produto não encontrado, `ensureProjectAccess` pro projeto.
- Mensagens de erro em pt-BR, mesmo tom do resto do arquivo.
- CSS: só `var(--token)`, nunca cor Tailwind hardcoded.
- Fora de escopo: remoção em massa na aba Produtos (só a página do produto).

---

## Task 1: `unassignBarcodeFromProduct` + rota `POST /barcode/unassign`

**Files:**
- Modify: `lib/barcode-assignment.ts` (adicionar função nova, nada existente muda)
- Create: `app/api/products/[id]/barcode/unassign/route.ts`
- Test: `tests/product-barcode-unassign-route.test.ts`

**Interfaces:**
- Consumes: `fromJsonString`/`toJsonString` de `lib/json.ts` (já importados em `lib/barcode-assignment.ts`); `ensureProjectAccess` de `lib/project-context.ts`; `getSessionUser`/`isCliente` de `lib/session.ts`; `prisma` de `lib/prisma.ts`.
- Produces: `unassignBarcodeFromProduct(product: { id: string; rawSpreadsheetData: string | null }): Promise<BarcodeUnassignOutcome>` onde `BarcodeUnassignOutcome = { kind: "unassigned" } | { kind: "not-pool-code" }`, exportada de `lib/barcode-assignment.ts`. Rota `POST /api/products/[id]/barcode/unassign` — consumida pela Task 2.

- [ ] **Step 1: Escrever o teste que falha para a rota**

Crie `tests/product-barcode-unassign-route.test.ts`:

```typescript
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isCliente: (user: { role?: string } | null) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  projectFindUnique,
  barcodeFindFirst,
  barcodeUpdate,
  productReviewUpdate,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  barcodeFindFirst: vi.fn(),
  barcodeUpdate: vi.fn(),
  productReviewUpdate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, update: productReviewUpdate },
    project: { findUnique: projectFindUnique },
    barcodePoolCode: { findFirst: barcodeFindFirst, update: barcodeUpdate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/barcode/unassign/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto X" };
const productComGtin = { id: "review-1", projectId: "project-1", sku: "SKU-1", gtin: "7891234567890", rawSpreadsheetData: null };

function request() {
  return new Request("http://localhost/api/products/review-1/barcode/unassign", { method: "POST" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  projectFindUnique.mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdate.mockReset();
  productReviewUpdate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    barcodePoolCode: { findFirst: barcodeFindFirst, update: barcodeUpdate },
    productReview: { update: productReviewUpdate }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  productReviewFindUnique.mockResolvedValue(productComGtin);
  barcodeUpdate.mockResolvedValue({});
  productReviewUpdate.mockResolvedValue({});
});

describe("POST /api/products/[id]/barcode/unassign", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(401);
  });

  it("usuario cliente nao pode remover codigo -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, role: "cliente" } as never);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(403);
    expect(productReviewFindUnique).not.toHaveBeenCalled();
  });

  it("produto nao encontrado -> 404", async () => {
    productReviewFindUnique.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(404);
  });

  it("sem acesso ao projeto -> 403", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(403);
  });

  it("produto sem gtin -> 400, nao mexe no pool", async () => {
    productReviewFindUnique.mockResolvedValue({ ...productComGtin, gtin: null });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(400);
    expect(barcodeFindFirst).not.toHaveBeenCalled();
  });

  it("gtin nao veio do pool (nenhum BarcodePoolCode ligado a este produto) -> 400, nao mexe em nada", async () => {
    barcodeFindFirst.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();
    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(barcodeUpdate).not.toHaveBeenCalled();
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("devolve o codigo ao pool e limpa o gtin do produto", async () => {
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(barcodeFindFirst).toHaveBeenCalledWith({
      where: { assignedProductReviewId: "review-1", status: "assigned" }
    });
    expect(barcodeUpdate).toHaveBeenCalledWith({
      where: { id: "code-1" },
      data: {
        status: "available",
        assignedAt: null,
        assignedProductReviewId: null,
        assignedProductSku: null,
        assignedProjectId: null,
        assignedProjectName: null,
        assignedByUserId: null,
        assignedByUserEmail: null
      }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: null, rawSpreadsheetData: "{}" }
    });
  });

  it("limpa so a chave GTIN do rawSpreadsheetData, preserva os demais campos", async () => {
    productReviewFindUnique.mockResolvedValue({
      ...productComGtin,
      rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste", GTIN: "7891234567890" })
    });
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(200);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: null, rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste" }) }
    });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-barcode-unassign-route.test.ts`
Expected: FAIL — `app/api/products/[id]/barcode/unassign/route.ts` ainda não existe.

- [ ] **Step 3: Adicionar `unassignBarcodeFromProduct` em `lib/barcode-assignment.ts`**

No FINAL do arquivo `lib/barcode-assignment.ts` (depois de `withdrawBarcodesForExternalUse`), adicione:

```typescript
export type BarcodeUnassignOutcome =
  | { kind: "unassigned" }
  | { kind: "not-pool-code" };

// Desfaz a atribuicao de um codigo do pool interno a um produto - devolve o
// codigo como disponivel pra outro produto usar. So funciona pra codigo que
// veio do pool (rastreado por assignedProductReviewId); quem chama ja
// confirmou isso (ver rota unassign - 400 se nao achar). Diferente de
// assignBarcodeToProduct, nao precisa do loop de compare-and-swap: aqui e
// uma operacao sobre UM registro ja identificado, nao uma disputa pelo
// "proximo disponivel" do pool.
export async function unassignBarcodeFromProduct(
  product: { id: string; rawSpreadsheetData: string | null }
): Promise<BarcodeUnassignOutcome> {
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});

  return prisma.$transaction(async (database) => {
    const code = await database.barcodePoolCode.findFirst({
      where: { assignedProductReviewId: product.id, status: "assigned" }
    });
    if (!code) return { kind: "not-pool-code" };

    await database.barcodePoolCode.update({
      where: { id: code.id },
      data: {
        status: "available",
        assignedAt: null,
        assignedProductReviewId: null,
        assignedProductSku: null,
        assignedProjectId: null,
        assignedProjectName: null,
        assignedByUserId: null,
        assignedByUserEmail: null
      }
    });

    await database.productReview.update({
      where: { id: product.id },
      data: { gtin: null, rawSpreadsheetData: toJsonString({ ...sheet, GTIN: undefined }) }
    });

    return { kind: "unassigned" };
  });
}
```

- [ ] **Step 4: Criar a rota**

Crie `app/api/products/[id]/barcode/unassign/route.ts`:

```typescript
import { NextResponse } from "next/server";
import { unassignBarcodeFromProduct } from "@/lib/barcode-assignment";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem remover codigo interno." }, { status: 403 });
  }

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });

  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  if (!product.gtin) {
    return NextResponse.json({ ok: false, error: "Produto nao tem codigo pra remover." }, { status: 400 });
  }

  const outcome = await unassignBarcodeFromProduct(product);

  if (outcome.kind === "not-pool-code") {
    return NextResponse.json({ ok: false, error: "Esse codigo nao veio do nosso pool interno - nao da pra devolver." }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 5: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-barcode-unassign-route.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 6: Rodar a suíte completa**

Run: `npx vitest run`
Expected: PASS em todos os arquivos.

- [ ] **Step 7: Commit**

```bash
git add lib/barcode-assignment.ts app/api/products/[id]/barcode/unassign tests/product-barcode-unassign-route.test.ts
git commit -m "feat(produtos): unassignBarcodeFromProduct + rota de devolver codigo ao pool"
```

---

## Task 2: UI — botão "Remover código" em `ProductSheetDataPanel.tsx`

**Files:**
- Modify: `app/products/[id]/page.tsx` (computa `barcodeFromPool`, passa como prop)
- Modify: `components/ProductSheetDataPanel.tsx` (prop nova + botão)

**Interfaces:**
- Consumes: `POST /api/products/[id]/barcode/unassign` (Task 1).
- Produces: `ProductSheetDataPanel` passa a exigir a prop `barcodeFromPool: boolean`.

- [ ] **Step 1: Calcular `barcodeFromPool` na página do produto**

Em `app/products/[id]/page.tsx`, logo depois de `if (!product) notFound();` (linha 45), adicione:

```typescript
  const barcodeFromPool = product.gtin
    ? Boolean(
        await prisma.barcodePoolCode.findFirst({
          where: { assignedProductReviewId: product.id, status: "assigned" },
          select: { id: true }
        })
      )
    : false;
```

- [ ] **Step 2: Passar a prop pro componente**

Troque (linha 483, dentro de `<CollapsibleSection title="Detalhes técnicos" defaultOpen>`):

```typescript
            <ProductSheetDataPanel product={product} isCliente={isCliente(user)} />
```

Para:

```typescript
            <ProductSheetDataPanel product={product} isCliente={isCliente(user)} barcodeFromPool={barcodeFromPool} />
```

- [ ] **Step 3: Adicionar a prop e o estado no componente**

Em `components/ProductSheetDataPanel.tsx`, troque a assinatura da função (linha 14):

```typescript
export function ProductSheetDataPanel({ product, isCliente = false }: { product: ProductReview; isCliente?: boolean }) {
```

Para:

```typescript
export function ProductSheetDataPanel({ product, isCliente = false, barcodeFromPool = false }: { product: ProductReview; isCliente?: boolean; barcodeFromPool?: boolean }) {
```

Logo depois da linha `const [barcodeError, setBarcodeError] = useState<string | null>(null);` (linha 49), adicione:

```typescript
  const [removingBarcode, setRemovingBarcode] = useState(false);
```

- [ ] **Step 4: Adicionar a função `removeBarcode`**

Logo depois do fechamento da função `assignBarcode` (depois da linha 108, `}`), adicione:

```typescript
  async function removeBarcode() {
    if (!window.confirm("Remover o código deste produto e liberar pra outro produto usar?")) return;
    setRemovingBarcode(true);
    setBarcodeError(null);
    try {
      const response = await fetch(`/api/products/${product.id}/barcode/unassign`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao remover codigo.");
      setForm((prev) => ({ ...prev, gtin: "" }));
      router.refresh();
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : "Falha ao remover codigo.");
    } finally {
      setRemovingBarcode(false);
    }
  }
```

- [ ] **Step 5: Adicionar o bloco de UI**

Logo depois do bloco existente que fecha em `)}` na linha 207 (o bloco `{!product.gtin && !isCliente && (...)}`, ANTES da linha `{barcodeError && ...}`), adicione:

```typescript
      {product.gtin && barcodeFromPool && !isCliente && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-card px-3 py-2" style={{ background: "var(--bg)" }}>
          <span className="text-sm" style={{ color: "var(--muted)" }}>Código interno do nosso pool.</span>
          <Button variant="secondary" className="h-7 px-3 text-xs" onClick={removeBarcode} disabled={removingBarcode}>
            {removingBarcode ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
            {removingBarcode ? "Removendo..." : "Remover código"}
          </Button>
        </div>
      )}
```

(O ícone `X` já está importado no topo do arquivo, linha 6 — usado em outro lugar do componente.)

- [ ] **Step 6: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: PASS, limpo, sem erros.

- [ ] **Step 7: Rodar a suíte completa**

Run: `npx vitest run`
Expected: PASS em todos os arquivos (não há teste unitário pra `ProductSheetDataPanel.tsx` nesta base — mesmo padrão já usado pra outros componentes client desta sessão).

- [ ] **Step 8: Commit**

```bash
git add "app/products/[id]/page.tsx" components/ProductSheetDataPanel.tsx
git commit -m "feat(produtos): botao de remover codigo de barras do pool na pagina do produto"
```
