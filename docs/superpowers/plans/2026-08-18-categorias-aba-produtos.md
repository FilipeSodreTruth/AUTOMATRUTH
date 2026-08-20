# Categoria na aba de Produtos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A aba de Produtos ganha uma coluna de categoria, um filtro por categoria, e um botão pra reatribuir categoria (existente ou nova) aos produtos selecionados em massa; a classificação por IA passa a evitar categoria quase-duplicada por diferença de espaço/maiúscula.

**Architecture:** Extensão pura de dados existentes (`productInclude` ganha a relação `category`) + uma rota bulk nova no servidor (mesmo padrão de `assign-bulk` do GTIN) que reusa o helper já existente `syncCategoryReferenceSlots` + UI nova em `ProductsWorklist.tsx`. O fix de nome duplicado é uma função pura nova (`findMatchingCategory`) plugada em `classifyProductCategories` antes do upsert.

**Tech Stack:** Next.js App Router, Prisma/Postgres, Vitest.

## Global Constraints

- pt-BR em UI, mensagens de erro e comentários de código.
- Rotas de API devolvem `NextResponse.json({ ok: boolean, ..., error?: string })`.
- Cores só via CSS custom properties de `app/globals.css` (`--ink`, `--muted`, `--panel`, `--bg`, `--neon`, `--ok`, `--warn`, `--info`, `--danger`), via `style={{}}` inline — nunca classe Tailwind de cor hardcoded.
- Reatribuir categoria em massa é **só pela seleção** (checkbox já existente) — sem seletor linha a linha na tabela.
- Categoria continua operador/admin only: o botão "Mudar categoria" fica escondido pra `isCliente` (a coluna/filtro de categoria, sendo só leitura informativa, fica visível pra todos os papéis — mesmo padrão da coluna Status hoje).
- Sem teste de componente `.tsx` (sem infraestrutura de teste de componente React no repo).
- Mesclar categorias já criadas e correspondência por significado entre nomes diferentes continuam fora do escopo (spec `docs/superpowers/specs/2026-08-18-categorias-aba-produtos-design.md`).

---

## Task 1: Fix da categoria quase-duplicada — `findMatchingCategory`

**Files:**
- Modify: `lib/product-category-import.ts`
- Test: `tests/product-category-import.test.ts` (já existe — adiciona casos novos)

**Interfaces:**
- Produces: `export function normalizeCategoryName(name: string): string`; `export function findMatchingCategory(existingCategories: CategoryOption[], name: string): CategoryOption | undefined` (ambas em `lib/product-category-import.ts`, reusando o tipo `CategoryOption` já importado de `@/lib/product-category-classifier`).
- Consumes: nada novo — só reorganiza a lógica que já existe dentro de `classifyProductCategories`.

- [ ] **Step 1: Escrever os testes novos**

Adicione ao arquivo já existente `tests/product-category-import.test.ts` (mantendo os testes que já estão lá):

```ts
import { normalizeCategoryName, findMatchingCategory } from "@/lib/product-category-import";

describe("normalizeCategoryName", () => {
  it("tira espaco duplicado e normaliza pra minusculo", () => {
    expect(normalizeCategoryName("Cores  e Acabamentos")).toBe("cores e acabamentos");
  });

  it("tira espaco faltando entre palavras coladas nao muda nada (limitacao conhecida)", () => {
    // "Cores eAcabamentos" NAO deve casar com "Cores e Acabamentos" - isso exigiria
    // correspondencia por significado, fora do escopo (ver spec).
    expect(normalizeCategoryName("Cores eAcabamentos")).toBe("cores eacabamentos");
  });

  it("tira espaco nas pontas", () => {
    expect(normalizeCategoryName("  Iluminacao  ")).toBe("iluminacao");
  });
});

describe("findMatchingCategory", () => {
  const existing = [{ id: "cat1", name: "Cores e Acabamentos" }, { id: "cat2", name: "Iluminacao" }];

  it("acha categoria existente com espaco duplo e minusculo diferente", () => {
    const found = findMatchingCategory(existing, "cores  e acabamentos");
    expect(found?.id).toBe("cat1");
  });

  it("acha categoria existente com maiuscula diferente", () => {
    const found = findMatchingCategory(existing, "ILUMINACAO");
    expect(found?.id).toBe("cat2");
  });

  it("nome genuinamente diferente nao acha nada", () => {
    expect(findMatchingCategory(existing, "Ferramentas")).toBeUndefined();
  });

  it("lista vazia nao acha nada", () => {
    expect(findMatchingCategory([], "Iluminacao")).toBeUndefined();
  });
});
```

E no `describe("classifyProductCategories", ...)` já existente, adicione:

```ts
  it("reaproveita categoria existente quando a IA devolve o nome so com espaco/maiuscula diferente", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "Luminaria", brand: null, productType: null }]);
    categoryFindMany.mockResolvedValue([{ id: "cat1", name: "Cores e Acabamentos" }]);
    classifyMock.mockResolvedValue([{ productId: "p1", categoryName: "cores  e acabamentos" }]);
    await classifyProductCategories("proj1", ["p1"]);
    expect(categoryUpsert).not.toHaveBeenCalled();
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1" } });
  });
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-import.test.ts`
Expected: FAIL — `normalizeCategoryName`/`findMatchingCategory` não existem ainda, e o teste novo de `classifyProductCategories` falha porque hoje sempre chama `categoryUpsert`.

- [ ] **Step 3: Implementar**

Em `lib/product-category-import.ts`, adicione as duas funções novas (antes de `classifyProductCategories`) e troque o trecho do upsert:

```ts
import { CategoryOption } from "@/lib/product-category-classifier";

// Normaliza pra comparar nomes de categoria ignorando diferenca de espaco
// duplicado/nas pontas e maiuscula/minuscula - a IA as vezes nao copia o nome
// existente ao pe da letra, e pedir mais capricho no prompt nao e confiavel
// (instrucao de prompt e so instrucao, nao trava - ver clampTitleSeo em
// lib/ai-copy.ts pro mesmo principio ja documentado neste repo). NAO pega
// nomes genuinamente diferentes (ex.: "Cores" vs "Cores e Acabamentos") -
// isso exigiria correspondencia por significado, fora do escopo.
export function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

// Acha, entre as categorias existentes, uma cujo nome normalizado bate com o
// nome dado - undefined se nenhuma bater.
export function findMatchingCategory(
  existingCategories: CategoryOption[],
  name: string
): CategoryOption | undefined {
  const normalized = normalizeCategoryName(name);
  return existingCategories.find((c) => normalizeCategoryName(c.name) === normalized);
}
```

Troque o corpo do `for (const result of results)` dentro de `classifyProductCategories`:

```ts
        for (const result of results) {
          const matched = findMatchingCategory(existingCategories, result.categoryName);
          const category = matched
            ? await prisma.productCategory.findUniqueOrThrow({ where: { id: matched.id } })
            : await prisma.productCategory.upsert({
                where: { projectId_name: { projectId, name: result.categoryName } },
                update: {},
                create: { projectId, name: result.categoryName }
              });
          await prisma.productReview.update({ where: { id: result.productId }, data: { categoryId: category.id } });
          await syncCategoryReferenceSlots(result.productId, category);
        }
```

(`findUniqueOrThrow` é necessário porque `matched` só tem `{id, name}` — `syncCategoryReferenceSlots` precisa de `needsExtraPhotos`/`referencePhoto1Url`/`referencePhoto2Url`, que não vêm no `select` de `existingCategories`. Não mude o `select` de `existingCategories` — ele é usado no prompt da IA, que só precisa do nome.)

Atualize o teste novo do Step 1 pra mockar esse `findUniqueOrThrow` também: adicione `categoryFindUniqueOrThrow` ao objeto `vi.hoisted` e ao mock de `@/lib/prisma` (`productCategory: { findMany: categoryFindMany, upsert: categoryUpsert, findUniqueOrThrow: categoryFindUniqueOrThrow }`), e no teste "reaproveita categoria existente..." adicione `categoryFindUniqueOrThrow.mockResolvedValue({ id: "cat1", name: "Cores e Acabamentos", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null });` antes de chamar `classifyProductCategories`.

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-import.test.ts`
Expected: PASS (todos os testes antigos + os novos deste task).

- [ ] **Step 5: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/product-category-import.ts tests/product-category-import.test.ts
git commit -m "fix(categorias): evita categoria quase-duplicada por espaco/maiuscula na classificacao por IA"
```

---

## Task 2: `category` chega em `ProductsWorklist` (dados)

**Files:**
- Modify: `lib/product-queue.ts`
- Modify: `app/products/page.tsx`

**Interfaces:**
- Produces: `QueueProduct.category: { id: string; name: string } | null` (via o tipo derivado `Awaited<ReturnType<typeof getProductQueue>>[number]`); nova prop `categories: { id: string; name: string }[]` em `ProductsWorklist`.
- Consumes: Task 3 (rota bulk) e Task 4 (UI) dependem dos dois.

- [ ] **Step 1: Adicionar `category` ao `productInclude`**

Em `lib/product-queue.ts`, no objeto `productInclude` (topo do arquivo), adicione:

```ts
const productInclude = {
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1, include: { candidate: true } },
  candidates: { orderBy: [{ score: "desc" as const }, { createdAt: "desc" as const }], take: 1 },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  images: { select: { slot: true, status: true, publicUrl: true } },
  category: { select: { id: true, name: true } }
};
```

- [ ] **Step 2: Buscar as categorias do projeto e passar pra `ProductsWorklist`**

Em `app/products/page.tsx`, adicione o import:

```ts
import { prisma } from "@/lib/prisma";
```

(Já está importado nesse arquivo pra outro uso — confirme antes de duplicar o import.)

Logo antes do `return (` final (depois de `const quotaTeamName = ...`), adicione:

```ts
  const categories = await prisma.productCategory.findMany({
    where: { projectId: project.id },
    select: { id: true, name: true },
    orderBy: { name: "asc" }
  });
```

E no JSX, adicione a prop nova em `<ProductsWorklist ... />`:

```tsx
        categories={categories}
```

- [ ] **Step 3: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: erro esperado nesta altura — `ProductsWorklist` ainda não declara a prop `categories` (Task 4 resolve). Se preferir, adicione a prop como opcional (`categories?: ...`) temporariamente na assinatura do componente só pra este typecheck passar zerado antes da Task 4 — mas como a Task 4 é a próxima deste mesmo plano, também é aceitável deixar esse erro pendente e resolvê-lo na Task 4, contanto que você rode o typecheck de novo no fim da Task 4 antes de considerar pronto.

- [ ] **Step 4: Commit**

```bash
git add lib/product-queue.ts app/products/page.tsx
git commit -m "feat(categorias): categoria chega na aba de Produtos (dados)"
```

---

## Task 3: Rota `POST /api/products/category/assign-bulk`

**Files:**
- Create: `app/api/products/category/assign-bulk/route.ts`
- Test: `tests/product-category-assign-bulk-route.test.ts`

**Interfaces:**
- Consumes: `syncCategoryReferenceSlots` de `@/lib/product-category-images` (já existe); `getCurrentProject` de `@/lib/project-context`; `isCliente` de `@/lib/session`.
- Produces: `POST /api/products/category/assign-bulk` com body `{ productIds: string[], categoryId: string | null }`, devolve `{ ok: true, updated: number }` ou `{ ok: false, error }`.

- [ ] **Step 1: Escrever o teste**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { getCurrentProject } = vi.hoisted(() => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
const { productFindMany, productUpdate, categoryFindUnique } = vi.hoisted(() => ({
  productFindMany: vi.fn(), productUpdate: vi.fn(), categoryFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productFindMany, update: productUpdate },
    productCategory: { findUnique: categoryFindUnique }
  }
}));
const { syncCategoryReferenceSlots } = vi.hoisted(() => ({ syncCategoryReferenceSlots: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ syncCategoryReferenceSlots }));

import { POST } from "@/app/api/products/category/assign-bulk/route";

function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  getCurrentProject.mockResolvedValue({ id: "proj1" });
  productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
  syncCategoryReferenceSlots.mockResolvedValue(undefined);
});

describe("POST /api/products/category/assign-bulk", () => {
  it("aplica a categoria aos produtos do projeto e sincroniza os slots 5/6 de cada um", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: true, referencePhoto1Url: "https://x/1", referencePhoto2Url: "https://x/2" });
    const res = await POST(body({ productIds: ["p1", "p2"], categoryId: "cat1" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(2);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1" } });
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p2" }, data: { categoryId: "cat1" } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledTimes(2);
  });

  it("categoryId null limpa a categoria de todos os selecionados", async () => {
    const res = await POST(body({ productIds: ["p1", "p2"], categoryId: null }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(2);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: null } });
    expect(syncCategoryReferenceSlots).toHaveBeenCalledWith("p1", null);
    expect(categoryFindUnique).not.toHaveBeenCalled();
  });

  it("categoria de outro projeto: 400, nao mexe em nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro", needsExtraPhotos: true, referencePhoto1Url: "x", referencePhoto2Url: "y" });
    const res = await POST(body({ productIds: ["p1"], categoryId: "cat1" }));
    expect(res.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("so aplica aos productIds que realmente pertencem ao projeto atual (produto de outro projeto e ignorado)", async () => {
    productFindMany.mockResolvedValue([{ id: "p1" }]); // p-outro-projeto nao volta da query (where projectId)
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await POST(body({ productIds: ["p1", "p-outro-projeto"], categoryId: "cat1" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.updated).toBe(1);
    expect(productUpdate).toHaveBeenCalledTimes(1);
  });

  it("cliente nao acessa (403)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("sem projeto selecionado: 400", async () => {
    getCurrentProject.mockResolvedValue(null);
    const res = await POST(body({ productIds: ["p1"], categoryId: null }));
    expect(res.status).toBe(400);
  });

  it("sem productIds: 400, nao consulta nada", async () => {
    const res = await POST(body({ productIds: [], categoryId: null }));
    expect(res.status).toBe(400);
    expect(productFindMany).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-assign-bulk-route.test.ts`
Expected: FAIL — a rota não existe.

- [ ] **Step 3: Implementar**

```ts
import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";

// Reatribui categoria em massa aos produtos selecionados na aba de Produtos.
// Mesmo padrao de app/api/products/barcode/assign-bulk/route.ts (rota bulk no
// servidor, nao loop de fetch no cliente). categoryId null limpa a categoria
// (mesmo efeito de "sem categoria").
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Clientes nao podem mudar categoria." }, { status: 403 });

  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Nenhum projeto selecionado." }, { status: 400 });

  const payload = await request.json().catch(() => ({}));
  const productIds: string[] = Array.isArray(payload.productIds) ? payload.productIds.filter((id: unknown) => typeof id === "string") : [];
  const categoryId: string | null = payload.categoryId ?? null;
  if (!productIds.length) return NextResponse.json({ ok: false, error: "Selecione ao menos um produto." }, { status: 400 });

  let category: { id: string; projectId: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null } | null = null;
  if (categoryId) {
    category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.projectId !== project.id) {
      return NextResponse.json({ ok: false, error: "Categoria invalida para este projeto." }, { status: 400 });
    }
  }

  const products = await prisma.productReview.findMany({
    where: { id: { in: productIds }, projectId: project.id },
    select: { id: true }
  });

  for (const product of products) {
    await prisma.productReview.update({ where: { id: product.id }, data: { categoryId } });
    await syncCategoryReferenceSlots(product.id, category);
  }

  return NextResponse.json({ ok: true, updated: products.length });
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-assign-bulk-route.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 5: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/products/category/assign-bulk/route.ts tests/product-category-assign-bulk-route.test.ts
git commit -m "feat(categorias): rota bulk pra reatribuir categoria a produtos selecionados"
```

---

## Task 4: Coluna, filtro e botão "Mudar categoria" em `ProductsWorklist.tsx`

**Files:**
- Modify: `components/products/ProductsWorklist.tsx`

**Interfaces:**
- Consumes: `POST /api/projects/${projectId}/categories` (já existe, Task 9 da feature original — cria categoria nova, body `{ name }`, resposta `{ ok: true, category: { id, name, ... } }`); `POST /api/products/category/assign-bulk` (Task 3 deste plano).
- Produces: prop nova `categories: { id: string; name: string }[]` na assinatura de `ProductsWorklist` (resolve o typecheck pendente da Task 2).

- [ ] **Step 1: Adicionar a prop e o estado do seletor de categoria**

Na assinatura de `ProductsWorklist` (`components/products/ProductsWorklist.tsx`), adicione a prop:

```ts
export function ProductsWorklist({
  products,
  isAdmin,
  isCliente,
  initialFilter,
  initialImgFilter,
  projectId,
  blingTag,
  projectErp,
  categories
}: {
  products: QueueProduct[];
  isAdmin: boolean;
  isCliente: boolean;
  initialFilter: string;
  initialImgFilter: string;
  projectId: string;
  blingTag: string;
  projectErp: "bling" | "olist";
  categories: { id: string; name: string }[];
}) {
```

Adicione o estado novo (perto dos outros `useState` do componente, ex. logo depois de `bulkGtinError`):

```ts
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [changingCategory, setChangingCategory] = useState(false);
  const [categoryChoice, setCategoryChoice] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
```

- [ ] **Step 2: Filtro por categoria — aplicar em `visible`**

No `useMemo` que calcula `visible`, adicione a checagem de categoria dentro do `.filter`:

```ts
  const visible = useMemo(() => {
    const filtered = products.filter((p) => {
      const eff = withEffectiveStatus(p);
      if (!matchesFilter(eff, filter)) return false;
      if (imgFilter !== "all" && !imageMatches(p, imgFilter)) return false;
      if (categoryFilter === "none" && p.category) return false;
      if (categoryFilter !== "all" && categoryFilter !== "none" && p.category?.id !== categoryFilter) return false;
      return true;
    });
    if (statusSort === "none") return filtered;
    return [...filtered].sort((a, b) => {
      const ra = statusOrderRank(statusOverrides[a.id] ?? a.status);
      const rb = statusOrderRank(statusOverrides[b.id] ?? b.status);
      return statusSort === "asc" ? ra - rb : rb - ra;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, filter, imgFilter, categoryFilter, statusSort, statusOverrides, bling.exportedNow, olist.exportedNow]);
```

- [ ] **Step 3: Select de filtro na barra superior**

Na barra de filtros (logo depois do bloco `{isAdmin && (...)}` que já tem o `Select` de Imagens, antes do bloco `{!isCliente && missingGtinCount > 0 && (...)}`), adicione:

```tsx
        <span className="ml-2 text-xs font-medium" style={{ color: "var(--muted)" }}>Categoria:</span>
        <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="h-9 w-auto text-xs">
          <option value="all">Todas</option>
          <option value="none">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
```

- [ ] **Step 4: Função de aplicar categoria em massa**

Adicione a função (perto de `onDelete`/`onSend`):

```ts
  async function applyCategoryToSelection() {
    setCategoryBusy(true);
    setCategoryError(null);
    try {
      let categoryId: string | null = categoryChoice || null;
      if (categoryChoice === "__new__") {
        const name = newCategoryName.trim();
        if (!name) throw new Error("Digite o nome da categoria nova.");
        const createRes = await fetch(`/api/projects/${projectId}/categories`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name })
        });
        const createData = await createRes.json().catch(() => ({}));
        if (!createRes.ok || !createData.ok) throw new Error(createData.error || "Falha ao criar categoria.");
        categoryId = createData.category.id;
      }
      const res = await fetch("/api/products/category/assign-bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productIds: [...selectedIds], categoryId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao mudar categoria.");
      setChangingCategory(false);
      setCategoryChoice("");
      setNewCategoryName("");
      router.refresh();
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : "Falha ao mudar categoria.");
    } finally {
      setCategoryBusy(false);
    }
  }
```

- [ ] **Step 5: Botão "Mudar categoria" na barra de seleção + painel inline**

Na barra de seleção (`{selectedIds.size > 0 && (...)}`), adicione o botão antes do botão `Excluir` — e, se `!isCliente`, o painel condicional:

```tsx
            {!isCliente && (
              <Button variant="secondary" onClick={() => setChangingCategory((v) => !v)}>
                <Pencil size={14} /> Mudar categoria
              </Button>
            )}
```

Logo depois do `</div>` que fecha a barra de seleção (mas ainda dentro do bloco `{selectedIds.size > 0 && (...)}`... na prática, adicione como um novo bloco condicional logo após o `</div>` de fechamento da barra superior inteira, antes do bloco `{toggleMsg && (...)}`), adicione o painel:

```tsx
      {changingCategory && (
        <div className="border-b px-4 py-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Categoria
              <Select value={categoryChoice} onChange={(e) => setCategoryChoice(e.target.value)} className="mt-1 h-9 w-56">
                <option value="">Sem categoria</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
                <option value="__new__">+ Criar nova categoria...</option>
              </Select>
            </label>
            {categoryChoice === "__new__" && (
              <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                Nome da categoria nova
                <input
                  className="mt-1 h-9 w-56 rounded-control border px-2 text-sm"
                  style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--ink)" }}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                />
              </label>
            )}
            <Button onClick={applyCategoryToSelection} disabled={categoryBusy}>
              {categoryBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Aplicar a {selectedIds.size} produto(s)
            </Button>
            <button type="button" onClick={() => { setChangingCategory(false); setCategoryError(null); }} className="text-xs hover:underline" style={{ color: "var(--muted)" }}>
              cancelar
            </button>
          </div>
          {categoryError && <p className="mt-2 text-xs font-semibold" style={{ color: "var(--danger)" }}>{categoryError}</p>}
        </div>
      )}
```

(`Pencil` e `Check` já estão importados de `lucide-react` no topo do arquivo — confirme antes de duplicar o import.)

- [ ] **Step 6: Coluna "Categoria" na tabela**

No `<thead>`, adicione a coluna nova entre Status e Ação:

```tsx
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Categoria</th>
              <th className="px-4 py-3 text-right">Ação</th>
```

No `<tbody>`, adicione a célula nova entre a `<td>` de Status e a `<td>` de Ação (mesmo `<tr>` de cada produto):

```tsx
                  <td className="px-4 py-3">
                    {product.category ? (
                      <Chip tone="info">{product.category.name}</Chip>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--muted)" }}>Sem categoria</span>
                    )}
                  </td>
```

- [ ] **Step 7: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros (resolve o pendente deixado pela Task 2).

- [ ] **Step 8: Testar manualmente no navegador**

Run: `npm run dev` (se não estiver rodando) — abrir `/products` com um projeto que já tenha categorias, conferir: coluna aparece, filtro funciona, selecionar produtos + "Mudar categoria" + escolher categoria existente aplica corretamente (`router.refresh()` atualiza a coluna), "+ Criar nova categoria..." cria e aplica na mesma ação, `categoryId: null` ("Sem categoria" no seletor do painel) limpa a categoria dos selecionados.

- [ ] **Step 9: Commit**

```bash
git add components/products/ProductsWorklist.tsx
git commit -m "feat(categorias): coluna, filtro e reatribuicao em massa de categoria na aba de Produtos"
```

---

## Task 5: Verificação final

**Files:** nenhum (só validação).

- [ ] **Step 1: Suíte completa**

Run: `npx vitest run`
Expected: todos os arquivos passando, contagem citada no HANDOFF.md.

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: build completo sem erro.

- [ ] **Step 4: Entrada em `lib/patch-notes.ts`**

Feature visível ao usuário final. Adicione no TOPO do array `PATCH_NOTES`:

```ts
  {
    date: "YYYY-MM-DD", // data do commit desta task
    title: "Categoria visível e editável na aba de Produtos",
    description: "A lista de Produtos agora mostra a categoria de cada item, tem um filtro por categoria, e um botão \"Mudar categoria\" pra reatribuir vários produtos selecionados de uma vez — inclusive criando uma categoria nova ali mesmo, sem precisar ir em Categorias primeiro."
  },
```

- [ ] **Step 5: Entrada em `HANDOFF.md`**

Nova seção no topo, resumindo: spec + plano seguidos, as 4 tasks de feature + esta de verificação, contagem final de arquivos/testes, e o fix da categoria quase-duplicada.

- [ ] **Step 6: Commit final**

```bash
git add lib/patch-notes.ts HANDOFF.md
git commit -m "docs: changelog e novidade de categoria na aba de Produtos"
```
