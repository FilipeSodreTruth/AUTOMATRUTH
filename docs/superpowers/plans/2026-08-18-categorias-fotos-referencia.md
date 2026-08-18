# Categorias de produto com fotos de referência por categoria — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produtos são classificados por IA em categorias no momento da importação; cada categoria tem 2 fotos de referência (usadas nos slots 5/6 de todos os produtos dela, em vez de upload manual por produto); exportação passa a exigir o conjunto completo de 6 fotos (ou 4, se a categoria dispensar fotos extra) para projetos criados a partir desta feature; um toggle novo de projeto ("cadastro base") pula a etapa de imagens inteira.

**Architecture:** Um modelo novo (`ProductCategory`, por projeto) + 2 campos novos em `Project` (`requiresFullImageSet`, `baseOnly`) + 1 campo novo em `ProductReview` (`categoryId`). Classificação por IA roda síncrona no fim do import (mesma infra de `lib/ai-copy.ts`, reaproveitando categorias existentes do projeto antes de propor novas). A aba de Imagens do produto troca upload manual por um seletor de categoria, que escreve no mesmo `ProductImage.styleReferenceUrl` que o worker (`scripts/text-image-worker.ts`) já processa — **o worker não muda**. Gate de exportação é uma função pura nova, plugada nas rotas `bling-api`/`olist-api` já existentes.

**Tech Stack:** Next.js App Router, Prisma/Postgres, OpenRouter (`AI_API_KEY`/`AI_MODEL`, já em uso), Vitest.

## Global Constraints

- pt-BR em UI, mensagens de erro e comentários de código.
- Rotas de API devolvem `NextResponse.json({ ok: boolean, ..., error?: string })`, exceto rotas de download de arquivo (que devolvem o binário direto, como as já existentes).
- Cores só via CSS custom properties de `app/globals.css` (`--ink`, `--muted`, `--panel`, `--bg`, `--neon`, `--ok`, `--warn`, `--info`, `--danger`), aplicadas com `style={{}}` inline — nunca classe Tailwind de cor hardcoded.
- Categorias e suas fotos são **por projeto** — nunca compartilhadas entre projetos.
- `requiresFullImageSet` deve nascer `false` para todo projeto que já existia antes da migration desta feature — só projetos criados depois exigem o conjunto completo de fotos.
- O worker de imagens (`scripts/text-image-worker.ts`) **não é modificado** nesta leva — toda a integração passa por `ProductImage.styleReferenceUrl`, que ele já lê.
- Sem teste de componente `.tsx` (sem infraestrutura de teste de componente React no repo) — só testes de função pura/rota (`tests/*.test.ts`, Vitest).
- Escopo (spec `docs/superpowers/specs/2026-08-18-categorias-fotos-referencia-design.md`): sem merge de categorias, sem reatribuição em massa pela lista de produtos, sem acesso de cliente (`role: "cliente"`) às categorias, sem upload manual de referência por produto (removido).

---

## Task 1: Schema — `ProductCategory`, `Project.requiresFullImageSet`/`baseOnly`, `ProductReview.categoryId`

**Files:**
- Modify: `prisma/schema.prisma`
- Create (gerado pelo Prisma, depois editado à mão): `prisma/migrations/<timestamp>_add_product_category/migration.sql`

**Interfaces:**
- Produces: modelo `ProductCategory { id, projectId, name, needsExtraPhotos, referencePhoto1Url, referencePhoto2Url, createdAt, updatedAt }`; `Project.requiresFullImageSet: boolean`; `Project.baseOnly: boolean`; `ProductReview.categoryId: string | null`. Todos os tasks seguintes dependem desses nomes exatos.

- [ ] **Step 1: Adicionar o modelo e os campos no schema**

Em `prisma/schema.prisma`, dentro de `model Project { ... }`, adicione (perto de `erp`):

```prisma
  // Passa a exigir o conjunto completo de fotos na exportacao (ver missingRequiredImages,
  // lib/erp-export-shared.ts). Nasce true; a migration que adiciona esta coluna faz
  // UPDATE manual para false em todo projeto que ja existia - so projeto novo exige.
  requiresFullImageSet Boolean @default(true)
  // Projeto so de cadastro (titulo + descricao) - pula a etapa de imagens inteira e
  // nunca exige foto na exportacao, mesmo sendo criado depois desta feature.
  baseOnly              Boolean @default(false)
```

E adicione a relação (perto de `products`):

```prisma
  categories    ProductCategory[]
```

Dentro de `model ProductReview { ... }`, adicione perto de `productType`:

```prisma
  // Categoria classificada por IA na importacao (ou ajustada na mao depois) - define
  // a foto de referencia dos slots 5/6 (lib/product-category-classifier.ts).
  categoryId         String?
```

E a relação (perto de `pricingResults`):

```prisma
  category           ProductCategory?      @relation(fields: [categoryId], references: [id], onDelete: SetNull)
```

No fim do arquivo (ou perto de `model Project`), o modelo novo:

```prisma
model ProductCategory {
  id                 String   @id @default(cuid())
  projectId          String
  name               String
  // false = "essa categoria nao precisa de fotos extra" - produto dela so exige as
  // 4 fotos normais (1-4) na exportacao, nunca gera slot 5/6.
  needsExtraPhotos   Boolean  @default(true)
  referencePhoto1Url String?
  referencePhoto2Url String?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
  project            Project          @relation(fields: [projectId], references: [id], onDelete: Cascade)
  products           ProductReview[]

  @@unique([projectId, name])
}
```

- [ ] **Step 2: Gerar a migration**

Run: `npm run prisma:migrate -- --name add_product_category`

Isso cria `prisma/migrations/<timestamp>_add_product_category/migration.sql` e já roda contra o banco local.

- [ ] **Step 3: Editar a migration gerada para o backfill**

Abra o arquivo `migration.sql` recém-criado. Logo depois da linha que adiciona a coluna
`"requiresFullImageSet"` (algo como `ALTER TABLE "Project" ADD COLUMN "requiresFullImageSet" BOOLEAN NOT NULL DEFAULT true;`), adicione uma linha nova:

```sql
UPDATE "Project" SET "requiresFullImageSet" = false;
```

Isso roda **uma vez**, no momento da migration — só afeta as linhas que já existem naquele instante. Todo `Project` criado depois (via `prisma.project.create`) nasce com o default `true` do schema, sem passar por esse `UPDATE`.

- [ ] **Step 4: Rodar a migration editada e regenerar o client**

Run: `npx prisma migrate reset --skip-seed --force && npm run prisma:migrate -- --name add_product_category`

(Se o passo 2 já tiver aplicado a migration ANTES da edição do Step 3 no seu ambiente local, use em vez disso: `npx prisma migrate resolve --rolled-back add_product_category && npm run prisma:migrate -- --name add_product_category` para reaplicar com o SQL editado. Confirme com `npx prisma studio` ou uma query direta que um projeto criado antes desta migration ficou com `requiresFullImageSet = false`.)

Run: `npx prisma generate`

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): adiciona ProductCategory, Project.requiresFullImageSet/baseOnly, ProductReview.categoryId"
```

---

## Task 2: Exportar `parseAiJson` de `lib/ai-copy.ts`

**Files:**
- Modify: `lib/ai-copy.ts` (função `parseAiJson`, hoje privada)
- Test: `tests/ai-copy-parse-json.test.ts`

**Interfaces:**
- Produces: `export function parseAiJson(content: string): any` — Task 3 importa isso.

- [ ] **Step 1: Escrever o teste (a função já existe, só não é exportada — o teste falha por causa do import)**

```ts
import { describe, it, expect } from "vitest";
import { parseAiJson } from "@/lib/ai-copy";

describe("parseAiJson", () => {
  it("parseia JSON puro", () => {
    expect(parseAiJson('{"a":1}')).toEqual({ a: 1 });
  });

  it("remove cerca de markdown (```json ... ```)", () => {
    expect(parseAiJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("extrai o primeiro objeto JSON de um texto com lixo ao redor", () => {
    expect(parseAiJson('Aqui esta: {"a":1} - obrigado')).toEqual({ a: 1 });
  });

  it("sem JSON valido, lanca erro", () => {
    expect(() => parseAiJson("nada aqui")).toThrow();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/ai-copy-parse-json.test.ts`
Expected: FAIL — `parseAiJson` não é exportado (`undefined is not a function` ou erro de import).

- [ ] **Step 3: Exportar a função**

Em `lib/ai-copy.ts`, troque:

```ts
function parseAiJson(content: string) {
```

por:

```ts
export function parseAiJson(content: string) {
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/ai-copy-parse-json.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/ai-copy.ts tests/ai-copy-parse-json.test.ts
git commit -m "refactor(ai-copy): exporta parseAiJson para reuso no classificador de categoria"
```

---

## Task 3: `lib/product-category-classifier.ts` — prompt + chamada de IA

**Files:**
- Create: `lib/product-category-classifier.ts`
- Test: `tests/product-category-classifier.test.ts`

**Interfaces:**
- Consumes: `parseAiJson` de `@/lib/ai-copy` (Task 2).
- Produces: `export type ClassifyItem = { id: string; name: string; brand: string | null; productType: string | null }`; `export type CategoryOption = { id: string; name: string }`; `export type ClassificationResult = { productId: string; categoryName: string }`; `export function buildClassificationPrompt(items: ClassifyItem[], existingCategories: CategoryOption[]): string`; `export async function classifyProductsWithAi(items: ClassifyItem[], existingCategories: CategoryOption[]): Promise<ClassificationResult[]>`. Task 4 consome `classifyProductsWithAi`.

- [ ] **Step 1: Escrever os testes**

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildClassificationPrompt, classifyProductsWithAi } from "@/lib/product-category-classifier";

describe("buildClassificationPrompt", () => {
  it("lista categorias existentes e produtos, e pede JSON no formato certo", () => {
    const prompt = buildClassificationPrompt(
      [{ id: "p1", name: "Luminaria LED", brand: "Osram", productType: null }],
      [{ id: "c1", name: "Iluminacao" }]
    );
    expect(prompt).toContain("Iluminacao");
    expect(prompt).toContain("p1 | Luminaria LED | marca: Osram | tipo: -");
    expect(prompt).toContain("atribuicoes");
    expect(prompt).toContain("Outros");
  });

  it("sem categoria existente, avisa que nao ha nenhuma ainda", () => {
    const prompt = buildClassificationPrompt([{ id: "p1", name: "X", brand: null, productType: null }], []);
    expect(prompt).toContain("nenhuma categoria existe ainda");
  });
});

describe("classifyProductsWithAi", () => {
  const originalEnv = process.env.AI_API_KEY;
  beforeEach(() => {
    process.env.AI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    process.env.AI_API_KEY = originalEnv;
    vi.unstubAllGlobals();
  });

  function mockAiResponse(content: string) {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] })
    } as Response);
  }

  it("devolve as atribuicoes da IA", async () => {
    mockAiResponse('{"atribuicoes":[{"produto_id":"p1","categoria":"Iluminacao"}]}');
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "Luminaria", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([{ productId: "p1", categoryName: "Iluminacao" }]);
  });

  it("descarta entrada com produto_id que nao estava na lista enviada", async () => {
    mockAiResponse('{"atribuicoes":[{"produto_id":"p999","categoria":"X"}]}');
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "Luminaria", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([]);
  });

  it("descarta entrada duplicada do mesmo produto (mantem so a primeira)", async () => {
    mockAiResponse(
      '{"atribuicoes":[{"produto_id":"p1","categoria":"A"},{"produto_id":"p1","categoria":"B"}]}'
    );
    const result = await classifyProductsWithAi(
      [{ id: "p1", name: "X", brand: null, productType: null }],
      []
    );
    expect(result).toEqual([{ productId: "p1", categoryName: "A" }]);
  });

  it("sem AI_API_KEY, lanca erro", async () => {
    delete process.env.AI_API_KEY;
    await expect(
      classifyProductsWithAi([{ id: "p1", name: "X", brand: null, productType: null }], [])
    ).rejects.toThrow("AI_API_KEY");
  });

  it("resposta HTTP com erro, lanca erro", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as Response);
    await expect(
      classifyProductsWithAi([{ id: "p1", name: "X", brand: null, productType: null }], [])
    ).rejects.toThrow("Erro IA 500");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-classifier.test.ts`
Expected: FAIL — `lib/product-category-classifier.ts` não existe.

- [ ] **Step 3: Implementar**

```ts
import { parseAiJson } from "@/lib/ai-copy";

export type ClassifyItem = { id: string; name: string; brand: string | null; productType: string | null };
export type CategoryOption = { id: string; name: string };
export type ClassificationResult = { productId: string; categoryName: string };

// Prompt puro (sem I/O) - testado isolado. Reaproveita as categorias que ja existem
// no projeto antes de propor uma nova, para nao duplicar "Iluminacao"/"Luminarias"
// a cada importacao (ver spec, secao "Reuso de categoria").
export function buildClassificationPrompt(items: ClassifyItem[], existingCategories: CategoryOption[]): string {
  const categoriesBlock = existingCategories.length
    ? existingCategories.map((c) => `- ${c.name}`).join("\n")
    : "(nenhuma categoria existe ainda neste projeto)";
  const productsBlock = items
    .map((item) => `${item.id} | ${item.name} | marca: ${item.brand || "-"} | tipo: ${item.productType || "-"}`)
    .join("\n");
  return [
    "Classifique cada produto abaixo numa categoria, para agrupar produtos parecidos que podem reaproveitar a mesma foto de referencia visual de estilo.",
    "",
    "Categorias que ja existem neste projeto (reaproveite uma delas sempre que o produto encaixar bem, em vez de criar categoria nova parecida):",
    categoriesBlock,
    "",
    "Produtos a classificar (um por linha, formato \"id | nome | marca | tipo\"):",
    productsBlock,
    "",
    "Responda em JSON no formato exato: {\"atribuicoes\":[{\"produto_id\":\"...\",\"categoria\":\"Nome da Categoria\"}]}.",
    "Toda categoria deve ter um nome curto e generico (ex.: \"Iluminacao\", \"Potes organizadores\"), nunca o nome de um produto especifico.",
    "TODO produto da lista precisa aparecer exatamente uma vez no resultado. Se nao tiver certeza, use a categoria \"Outros\"."
  ].join("\n");
}

// Chamada de rede - mesma infra de lib/ai-copy.ts (OpenRouter via AI_API_KEY/AI_MODEL),
// sem provedor novo. So texto (sem foto): classificacao nao precisa de imagem.
export async function classifyProductsWithAi(
  items: ClassifyItem[],
  existingCategories: CategoryOption[]
): Promise<ClassificationResult[]> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "google/gemini-3-flash-preview";
  const prompt = buildClassificationPrompt(items, existingCategories);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria Mercado Livre"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Responda somente JSON valido, curto, sem markdown e seguindo exatamente o modelo pedido." },
          { role: "user", content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 2000
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite da IA excedido ao classificar categorias");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);
  const content = raw.choices?.[0]?.message?.content ?? "";
  const parsed = parseAiJson(content) as { atribuicoes?: Array<{ produto_id?: string; categoria?: string }> };

  const validIds = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  const results: ClassificationResult[] = [];
  for (const entry of parsed.atribuicoes ?? []) {
    const productId = String(entry.produto_id || "");
    const categoryName = String(entry.categoria || "").trim();
    if (!productId || !categoryName || !validIds.has(productId) || seen.has(productId)) continue;
    seen.add(productId);
    results.push({ productId, categoryName });
  }
  return results;
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-classifier.test.ts`
Expected: PASS (8 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/product-category-classifier.ts tests/product-category-classifier.test.ts
git commit -m "feat(categorias): classificador de produto por IA (prompt + chamada)"
```

---

## Task 4: `lib/product-category-import.ts` + hook no bulk import

**Files:**
- Create: `lib/product-category-import.ts`
- Test: `tests/product-category-import.test.ts`
- Modify: `app/api/curation/products/bulk/route.ts`

**Interfaces:**
- Consumes: `classifyProductsWithAi` de `@/lib/product-category-classifier` (Task 3); `prisma` de `@/lib/prisma`.
- Produces: `export async function classifyProductCategories(projectId: string, productIds: string[]): Promise<void>`.

- [ ] **Step 1: Escrever o teste**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { projectFindUnique, productFindMany, productUpdate, categoryFindMany, categoryUpsert } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productUpdate: vi.fn(),
  categoryFindMany: vi.fn(),
  categoryUpsert: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productFindMany, update: productUpdate },
    productCategory: { findMany: categoryFindMany, upsert: categoryUpsert }
  }
}));
const classifyMock = vi.fn();
vi.mock("@/lib/product-category-classifier", () => ({ classifyProductsWithAi: classifyMock }));

import { classifyProductCategories } from "@/lib/product-category-import";

beforeEach(() => {
  vi.clearAllMocks();
  projectFindUnique.mockResolvedValue({ baseOnly: false });
  categoryFindMany.mockResolvedValue([]);
  categoryUpsert.mockResolvedValue({ id: "cat1" });
});

describe("classifyProductCategories", () => {
  it("projeto baseOnly: nao chama a IA nem toca em produto", async () => {
    projectFindUnique.mockResolvedValue({ baseOnly: true });
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "X", brand: null, productType: null }]);
    await classifyProductCategories("proj1", ["p1"]);
    expect(classifyMock).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("classifica e grava categoryId em cada produto", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "Luminaria", brand: null, productType: null }]);
    classifyMock.mockResolvedValue([{ productId: "p1", categoryName: "Iluminacao" }]);
    await classifyProductCategories("proj1", ["p1"]);
    expect(categoryUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId_name: { projectId: "proj1", name: "Iluminacao" } }
      })
    );
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1" } });
  });

  it("falha da IA no lote: nenhum produto do lote e tocado (fica sem categoria)", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "X", brand: null, productType: null }]);
    classifyMock.mockRejectedValue(new Error("timeout"));
    await expect(classifyProductCategories("proj1", ["p1"])).resolves.toBeUndefined();
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("sem productIds, nao consulta nada", async () => {
    await classifyProductCategories("proj1", []);
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("mais de 30 produtos: divide em lotes", async () => {
    const many = Array.from({ length: 35 }, (_, i) => ({ id: `p${i}`, originalName: `N${i}`, brand: null, productType: null }));
    productFindMany.mockResolvedValue(many);
    classifyMock.mockResolvedValue([]);
    await classifyProductCategories("proj1", many.map((p) => p.id));
    expect(classifyMock).toHaveBeenCalledTimes(2);
    expect(classifyMock.mock.calls[0][0]).toHaveLength(30);
    expect(classifyMock.mock.calls[1][0]).toHaveLength(5);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-import.test.ts`
Expected: FAIL — `lib/product-category-import.ts` não existe.

- [ ] **Step 3: Implementar**

```ts
import { prisma } from "@/lib/prisma";
import { classifyProductsWithAi } from "@/lib/product-category-classifier";

const BATCH_SIZE = 30;

// Classifica os produtos importados em categoria, por IA, reaproveitando as
// categorias que ja existem no projeto (busca de novo a cada lote, para um lote
// posterior reaproveitar categoria criada por um lote anterior NESTA mesma
// importacao). Falha de rede/rate limit num lote nao derruba o import - os
// produtos daquele lote ficam com categoryId null (tratado como "precisa de
// fotos extra" no gate de exportacao ate alguem corrigir).
export async function classifyProductCategories(projectId: string, productIds: string[]): Promise<void> {
  if (!productIds.length) return;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { baseOnly: true } });
  if (!project || project.baseOnly) return;

  const products = await prisma.productReview.findMany({
    where: { id: { in: productIds } },
    select: { id: true, originalName: true, brand: true, productType: true }
  });
  if (!products.length) return;

  for (let i = 0; i < products.length; i += BATCH_SIZE) {
    const batch = products.slice(i, i + BATCH_SIZE);
    const existingCategories = await prisma.productCategory.findMany({
      where: { projectId },
      select: { id: true, name: true }
    });
    try {
      const results = await classifyProductsWithAi(
        batch.map((p) => ({ id: p.id, name: p.originalName, brand: p.brand, productType: p.productType })),
        existingCategories
      );
      for (const result of results) {
        const category = await prisma.productCategory.upsert({
          where: { projectId_name: { projectId, name: result.categoryName } },
          update: {},
          create: { projectId, name: result.categoryName }
        });
        await prisma.productReview.update({ where: { id: result.productId }, data: { categoryId: category.id } });
      }
    } catch {
      // best-effort: produtos deste lote continuam sem categoria.
    }
  }
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-import.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Chamar no fim do bulk import**

Em `app/api/curation/products/bulk/route.ts`, adicione o import:

```ts
import { classifyProductCategories } from "@/lib/product-category-import";
```

E logo antes do `return NextResponse.json({ ... })` final, adicione:

```ts
  const importedIds = results
    .filter((item): item is Extract<typeof item, { ok: true }> => item.ok)
    .map((item) => item.productReviewId);
  await classifyProductCategories(project.id, importedIds);
```

- [ ] **Step 6: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros.

- [ ] **Step 7: Commit**

```bash
git add lib/product-category-import.ts tests/product-category-import.test.ts app/api/curation/products/bulk/route.ts
git commit -m "feat(categorias): classifica produtos em categoria no fim do import"
```

---

## Task 5: Gate de exportação — `missingRequiredImages`

**Files:**
- Modify: `lib/erp-export-shared.ts`
- Test: `tests/erp-export-shared-missing-images.test.ts`

**Interfaces:**
- Produces: `export function missingRequiredImages(product: Pick<ExportProduct, "images" | "category">, project: Pick<Project, "baseOnly" | "requiresFullImageSet">): string[] | null`. Task 6 consome isso.
- `ExportProduct` (tipo já existente no arquivo) ganha o campo `category: { needsExtraPhotos: boolean } | null`.

- [ ] **Step 1: Escrever o teste**

```ts
import { describe, it, expect } from "vitest";
import { missingRequiredImages } from "@/lib/erp-export-shared";

const APPROVED_4 = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((slot) => ({
  slot, status: "approved", publicUrl: "https://x/" + slot
}));
const APPROVED_6 = [...APPROVED_4, ...["5-referencia-1", "6-referencia-2"].map((slot) => ({
  slot, status: "approved", publicUrl: "https://x/" + slot
}))];

describe("missingRequiredImages", () => {
  it("projeto baseOnly: sempre null, mesmo sem foto nenhuma", () => {
    expect(missingRequiredImages(
      { images: [], category: null },
      { baseOnly: true, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("projeto antigo (requiresFullImageSet false): sempre null", () => {
    expect(missingRequiredImages(
      { images: [], category: null },
      { baseOnly: false, requiresFullImageSet: false }
    )).toBeNull();
  });

  it("sem categoria (tratado como precisa de fotos extra): exige as 6", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4 as never, category: null },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["5-referencia-1", "6-referencia-2"]);
  });

  it("categoria com needsExtraPhotos=true, com as 6 aprovadas: null", () => {
    expect(missingRequiredImages(
      { images: APPROVED_6 as never, category: { needsExtraPhotos: true } },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, so as 4 aprovadas: null (nao exige 5/6)", () => {
    expect(missingRequiredImages(
      { images: APPROVED_4 as never, category: { needsExtraPhotos: false } },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, faltando 1 das 4: lista o que falta", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4.slice(0, 3) as never, category: { needsExtraPhotos: false } },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["4-ambientada"]);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/erp-export-shared-missing-images.test.ts`
Expected: FAIL — `missingRequiredImages` não existe.

- [ ] **Step 3: Implementar**

Em `lib/erp-export-shared.ts`, adicione o import no topo:

```ts
import { Project } from "@prisma/client";
import { ALL_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
```

Modifique o tipo `ExportProduct` (adicione o campo `category`):

```ts
export type ExportProduct = ProductReview & {
  aiGenerations: AiGeneration[];
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
  images: ProductImage[];
  category: { needsExtraPhotos: boolean } | null;
};
```

E adicione a função nova (perto de `approvedImageLinks`):

```ts
// Gate de exportacao: null = pode exportar. Array = lista de slots que faltam
// (foto aprovada), pro operador ver exatamente o motivo. So se aplica a projeto
// NOVO (requiresFullImageSet) e nao-baseOnly - projeto anterior a esta feature
// nunca e bloqueado (ver spec 2026-08-18-categorias-fotos-referencia-design.md).
export function missingRequiredImages(
  product: Pick<ExportProduct, "images" | "category">,
  project: Pick<Project, "baseOnly" | "requiresFullImageSet">
): string[] | null {
  if (project.baseOnly || !project.requiresFullImageSet) return null;
  // Produto sem categoria = tratado como o caso mais restrito (precisa das 6),
  // nunca deixa passar sem querer so por falta de classificacao.
  const needsExtra = product.category ? product.category.needsExtraPhotos : true;
  const requiredSlots: readonly string[] = needsExtra ? [...ALL_SLOTS, ...REFERENCE_SLOTS] : ALL_SLOTS;
  const approvedSlots = new Set(
    product.images.filter((img) => img.status === "approved" && img.publicUrl).map((img) => img.slot)
  );
  const missing = requiredSlots.filter((slot) => !approvedSlots.has(slot));
  return missing.length ? missing : null;
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/erp-export-shared-missing-images.test.ts`
Expected: PASS (6 testes).

- [ ] **Step 5: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: sem erro novo (outros callers de `ExportProduct`/`approvedImageLinks` continuam batendo — o campo `category` só é usado dentro de `missingRequiredImages`, ainda não é exigido em lugar nenhum até a Task 6).

- [ ] **Step 6: Commit**

```bash
git add lib/erp-export-shared.ts tests/erp-export-shared-missing-images.test.ts
git commit -m "feat(export): missingRequiredImages - gate das 6 fotos por categoria"
```

---

## Task 6: Plugar o gate nas rotas `bling-api` e `olist-api`

**Files:**
- Modify: `app/api/export/bling-api/route.ts`
- Modify: `app/api/export/olist-api/route.ts`
- Test: `tests/bling-api-export-photo-gate.test.ts`
- Test: `tests/olist-api-export-photo-gate.test.ts`

**Interfaces:**
- Consumes: `missingRequiredImages` de `@/lib/erp-export-shared` (Task 5).

- [ ] **Step 1: Escrever o teste do Bling (o do Olist é o espelho exato, trocando os nomes)**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser }));
const { getCurrentProject } = vi.hoisted(() => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
const { productFindFirst, productFindMany } = vi.hoisted(() => ({ productFindFirst: vi.fn(), productFindMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findFirst: productFindFirst, findMany: productFindMany } } }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn().mockResolvedValue({ connected: true }) }));
vi.mock("@/lib/bling-products", () => ({
  getBlingVariationIndex: vi.fn(), normAttr: vi.fn(), setBlingStock: vi.fn(), upsertBlingProduct: vi.fn()
}));
vi.mock("@/lib/bling-stock-plan", () => ({ planBlingStock: vi.fn().mockReturnValue([]) }));
vi.mock("@/lib/bling-api-export", () => ({ buildBlingProductPayload: vi.fn().mockReturnValue({ codigo: "SKU1" }) }));

import { POST } from "@/app/api/export/bling-api/route";

const project = { id: "proj1", erp: "bling", baseOnly: false, requiresFullImageSet: true };

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1", role: "admin" });
  getCurrentProject.mockResolvedValue(project);
  productFindMany.mockResolvedValue([]);
});

function postBody(body: unknown) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("POST /api/export/bling-api - gate de fotos", () => {
  it("produto sem categoria e sem as 6 fotos: bloqueia com a lista do que falta", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null,
      images: [{ slot: "1-fundo-branco", status: "approved", publicUrl: "https://x" }]
    });
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(false);
    expect(data.error).toContain("2-especificacoes");
  });

  it("categoria sem needsExtraPhotos, com as 4 aprovadas: segue pro export normal", async () => {
    productFindFirst.mockResolvedValue({
      id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: { needsExtraPhotos: false },
      images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((slot) => ({
        slot, status: "approved", publicUrl: "https://x/" + slot
      }))
    });
    const { upsertBlingProduct } = await import("@/lib/bling-products");
    vi.mocked(upsertBlingProduct).mockResolvedValue({ ok: true, blingId: "b1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it("projeto sem requiresFullImageSet (antigo): nunca bloqueia por foto", async () => {
    getCurrentProject.mockResolvedValue({ ...project, requiresFullImageSet: false });
    productFindFirst.mockResolvedValue({ id: "p1", sku: "SKU1", originalName: "Produto X", stock: 1, category: null, images: [] });
    const { upsertBlingProduct } = await import("@/lib/bling-products");
    vi.mocked(upsertBlingProduct).mockResolvedValue({ ok: true, blingId: "b1", action: "created" } as never);
    const res = await POST(postBody({ productId: "p1" }));
    const data = await res.json();
    expect(data.ok).toBe(true);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/bling-api-export-photo-gate.test.ts`
Expected: FAIL — o gate ainda não existe na rota (o teste do 1º caso recebe `ok: true` em vez de `false`).

- [ ] **Step 3: Implementar no Bling**

Em `app/api/export/bling-api/route.ts`:

1. Adicione o import: `import { missingRequiredImages } from "@/lib/erp-export-shared";`
2. No `INCLUDE` (topo do arquivo), adicione a linha `category: { select: { needsExtraPhotos: true } },`.
3. No `GET`, troque o `select` do `findMany` de `{ id: true, originalName: true, sku: true }` para incluir imagens e categoria, e filtre os bloqueados antes de montar a resposta:

```ts
  const products = await prisma.productReview.findMany({
    where: { projectId: project.id, relationType: { not: "variation" }, ...EXPORTABLE_WHERE },
    select: {
      id: true, originalName: true, sku: true,
      images: { select: { slot: true, status: true, publicUrl: true } },
      category: { select: { needsExtraPhotos: true } }
    },
    orderBy: { createdAt: "asc" }
  });
  const exportable = products.filter((p) => !missingRequiredImages(p as never, project));

  return NextResponse.json({
    ok: true,
    connected: connection.connected,
    products: exportable.map((p) => ({ id: p.id, name: p.originalName }))
  });
```

4. No `POST`, logo depois de `if (!parent) return NextResponse.json(...)`, adicione:

```ts
  const missingImages = missingRequiredImages(parent, project);
  if (missingImages) {
    return NextResponse.json({
      ok: false,
      productId,
      name: parent.originalName,
      error: `Faltam fotos aprovadas: ${missingImages.join(", ")}.`
    });
  }
```

- [ ] **Step 4: Repetir passos 1-3 no Olist**

Mesmo padrão em `app/api/export/olist-api/route.ts` (mesma estrutura de `INCLUDE`/`EXPORTABLE_WHERE`/`GET`/`POST` já verificada — espelho do Bling).

- [ ] **Step 5: Escrever e rodar o teste do Olist**

Mesmo teste do Step 1, trocando os mocks de `@/lib/bling-*` pelos equivalentes `@/lib/olist-*` (`getOlistConnectionStatus`, `resolveOlistBrandId`, `setOlistStock`, `upsertOlistProduct`, `@/lib/olist-api-export` → `buildOlistProductPayload`) e o import de `POST` para `@/app/api/export/olist-api/route`.

Run: `npx vitest run tests/bling-api-export-photo-gate.test.ts tests/olist-api-export-photo-gate.test.ts`
Expected: PASS (3 testes em cada arquivo).

- [ ] **Step 6: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros.

- [ ] **Step 7: Commit**

```bash
git add app/api/export/bling-api/route.ts app/api/export/olist-api/route.ts tests/bling-api-export-photo-gate.test.ts tests/olist-api-export-photo-gate.test.ts
git commit -m "feat(export): bloqueia envio pro Bling/Olist sem o conjunto de fotos exigido"
```

**Nota de escopo** (documentar no PR/HANDOFF, não é um passo de código): o gate é aplicado só nas 2 rotas de "enviar pro ERP de verdade" (`bling-api`, `olist-api`), que é o que o botão "Enviar pro Bling/Olist" chama. A rota de CSV (`app/api/export/bling/route.ts`) explicitamente baixa produto selecionado **mesmo sem título/descrição prontos** (comentário já existente no arquivo, pedido do dono do produto) — aplicar o mesmo gate ali contradiria esse comportamento documentado, por isso fica de fora. A rota legada `app/api/n8n/products/[id]/export/route.ts` (callback de webhook, não é o fluxo que a tela usa hoje) também fica de fora.

---

## Task 7: Rota `PATCH /api/products/[id]/category` (substitui upload manual)

**Files:**
- Create: `app/api/products/[id]/category/route.ts`
- Delete: `app/api/products/[id]/style-reference-images/route.ts`
- Delete: `tests/style-reference-images-route.test.ts`
- Test: `tests/product-category-route.test.ts`

**Interfaces:**
- Produces: `PATCH /api/products/[id]/category` com body `{ categoryId: string | null }`, devolve `{ ok: true }` ou `{ ok: false, error }`.

- [ ] **Step 1: Escrever o teste**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, projectFindUnique, categoryFindUnique, imageUpsert, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), projectFindUnique: vi.fn(), categoryFindUnique: vi.fn(),
  imageUpsert: vi.fn(), imageDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique, update: vi.fn() },
    project: { findUnique: projectFindUnique },
    productCategory: { findUnique: categoryFindUnique },
    productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany }
  }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));

import { PATCH } from "@/app/api/products/[id]/category/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";

const params = { params: Promise.resolve({ id: "p1" }) };
function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  imageUpsert.mockResolvedValue({ id: "img1" });
});

describe("PATCH /api/products/[id]/category", () => {
  it("categoria com as 2 fotos: cria/atualiza os slots 5/6 como generating", async () => {
    categoryFindUnique.mockResolvedValue({
      id: "cat1", projectId: "proj1", needsExtraPhotos: true,
      referencePhoto1Url: "https://cdn/1.jpg", referencePhoto2Url: "https://cdn/2.jpg"
    });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(200);
    expect(imageUpsert).toHaveBeenCalledTimes(2);
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/1.jpg" })
      })
    );
  });

  it("categoria needsExtraPhotos=false: remove os slots 5/6, nao cria nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(200);
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });

  it("categoria de outro projeto: 400, nao mexe em nada", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro", needsExtraPhotos: true, referencePhoto1Url: "x", referencePhoto2Url: "y" });
    const res = await PATCH(body({ categoryId: "cat1" }), params);
    expect(res.status).toBe(400);
    expect(imageUpsert).not.toHaveBeenCalled();
  });

  it("categoryId null: limpa a categoria e remove os slots 5/6", async () => {
    const res = await PATCH(body({ categoryId: null }), params);
    expect(res.status).toBe(200);
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem tocar em nada", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await PATCH(body({ categoryId: null }), params);
    expect(res.status).toBe(403);
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-route.test.ts`
Expected: FAIL — a rota não existe.

- [ ] **Step 3: Implementar a rota**

```ts
import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Troca a categoria do produto - substitui o upload manual de referencia (slots
// 5/6). Categoria com as 2 fotos configuradas regenera os slots (mesmo upsert que
// a rota antiga fazia); sem as 2 fotos, ou categoria sem needsExtraPhotos, ou
// categoryId null: remove os slots 5/6 existentes.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const categoryId: string | null = body?.categoryId ?? null;

  if (categoryId) {
    const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.projectId !== access.product!.projectId) {
      return NextResponse.json({ ok: false, error: "Categoria invalida para este projeto." }, { status: 400 });
    }
    await prisma.productReview.update({ where: { id }, data: { categoryId } });
    if (category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
      const refs: [string, string] = [category.referencePhoto1Url, category.referencePhoto2Url];
      for (let i = 0; i < REFERENCE_SLOTS.length; i++) {
        const slot = REFERENCE_SLOTS[i];
        await prisma.productImage.upsert({
          where: { productReviewId_slot: { productReviewId: id, slot } },
          create: { productReviewId: id, slot, label: i === 0 ? "Referência 1" : "Referência 2", status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null },
          update: { status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null }
        });
      }
      return NextResponse.json({ ok: true });
    }
  } else {
    await prisma.productReview.update({ where: { id }, data: { categoryId: null } });
  }

  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot: { in: [...REFERENCE_SLOTS] } } });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-route.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Remover a rota antiga e seu teste**

Run: `rm app/api/products/[id]/style-reference-images/route.ts tests/style-reference-images-route.test.ts`

- [ ] **Step 6: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros (nenhum outro arquivo referencia a rota removida — confirmado na Task 8, que troca quem chama isso na UI).

- [ ] **Step 7: Commit**

```bash
git add app/api/products/[id]/category/route.ts tests/product-category-route.test.ts
git rm app/api/products/[id]/style-reference-images/route.ts tests/style-reference-images-route.test.ts
git commit -m "feat(categorias): rota PATCH /api/products/[id]/category substitui upload manual de referencia"
```

---

## Task 8: `ProductImagesPanel.tsx` — seletor de categoria no lugar do upload

**Files:**
- Modify: `components/ProductImagesPanel.tsx`
- Modify: `components/ProductImagesSection.tsx`
- Modify: `app/products/[id]/page.tsx`

**Interfaces:**
- Consumes: `PATCH /api/products/[id]/category` (Task 7).
- Produces: `ProductImagesPanel` ganha as props `categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[]` e `currentCategoryId: string | null`.

- [ ] **Step 1: Trocar a seção de upload manual pelo seletor**

Em `components/ProductImagesPanel.tsx`:

1. Remova a constante `REFERENCE_SLOTS` (não é mais usada pra upload — ainda é útil como lista de labels, então troque por um `const REFERENCE_SLOT_LABELS = ["Referência 1", "Referência 2"];` usado só na preview).
2. Remova os estados e funções que só serviam pro upload manual: `uploadingRefSlot`, `removingRefSlot`, `draggingRefSlot`, `refUrlInputs`, `uploadRefFile`, `handleRefUpload`, `onRefDrop`, `saveRefUrl`, `removeRefSlot`.
3. Adicione as props novas na assinatura do componente:

```ts
export function ProductImagesPanel({
  productId, productName, images: initialImages, categories, currentCategoryId
}: {
  productId: string;
  productName?: string;
  images: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
}) {
```

4. Adicione o estado e o handler (perto dos outros `useState`):

```ts
  const [categoryId, setCategoryId] = useState(currentCategoryId);
  const [savingCategory, setSavingCategory] = useState(false);

  async function changeCategory(next: string) {
    const nextId = next || null;
    setSavingCategory(true);
    setCategoryId(nextId);
    try {
      const response = await fetch(`/api/products/${productId}/category`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categoryId: nextId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao trocar a categoria.");
      await refresh();
    } catch (error) {
      setCategoryId(currentCategoryId);
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao trocar a categoria." });
    } finally {
      setSavingCategory(false);
    }
  }

  const selectedCategory = categories.find((c) => c.id === categoryId) ?? null;
```

5. Troque o bloco JSX inteiro da seção "Imagens extras por referência" (o `<div className="mt-5 border-t pt-4" ...>` que contém o comentário `{/* Imagens EXTRAS por referencia visual: ... */}` até o `<ConfirmDialog open={removingRefSlot !== null} .../>` correspondente) por:

```tsx
      {/* Imagens EXTRAS por referencia (slots 5/6): definidas pela CATEGORIA do
          produto, nao por upload manual - todos os produtos da mesma categoria
          reaproveitam a mesma referencia de estilo (ver gestao de categorias). */}
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <h3 className="mb-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>
          Imagens extras por referência <span className="font-normal" style={{ color: "var(--muted)" }}>— definidas pela categoria do produto</span>
        </h3>
        <label className="mt-2 block text-xs font-medium" style={{ color: "var(--muted)" }}>
          Categoria
          <select
            className="mt-1 h-9 w-full max-w-xs rounded-control border px-2 text-sm"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            value={categoryId ?? ""}
            disabled={savingCategory}
            onChange={(event) => changeCategory(event.target.value)}
          >
            <option value="">Sem categoria</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}{!category.needsExtraPhotos ? " (sem fotos extra)" : ""}
              </option>
            ))}
          </select>
        </label>
        {!selectedCategory ? (
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Sem categoria: este produto não gera slots 5/6.</p>
        ) : !selectedCategory.needsExtraPhotos ? (
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Essa categoria não precisa de fotos extra.</p>
        ) : !selectedCategory.referencePhoto1Url || !selectedCategory.referencePhoto2Url ? (
          <p className="mt-2 text-xs" style={{ color: "var(--warn)" }}>Essa categoria ainda não tem as 2 fotos de referência definidas — fale com o admin.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {REFERENCE_SLOTS.map((slotDef, index) => {
              const image = bySlot.get(slotDef.key);
              const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
              const previewUrl = image?.publicUrl ?? (index === 0 ? selectedCategory.referencePhoto1Url : selectedCategory.referencePhoto2Url);
              return (
                <div key={slotDef.key} className="flex flex-col gap-2">
                  <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                    {image?.publicUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a href={image.publicUrl} target="_blank" rel="noreferrer">
                        <img src={image.publicUrl} alt={slotDef.label} className="h-full w-full object-cover" />
                      </a>
                    ) : image?.status === "generating" ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                        <Loader2 size={20} className="animate-spin" />
                        <span>{isQueued(image) ? "Na fila..." : "Gerando..."}</span>
                      </div>
                    ) : previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewUrl} alt="Referência da categoria" className="h-full w-full object-cover opacity-60" />
                    ) : null}
                  </div>
                  <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>
                  {image?.publicUrl ? (
                    <div className="flex gap-1.5">
                      <Button variant="primary" className="h-8 flex-1 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "approved"} onClick={() => setStatus(slotDef.key, "approved")}>
                        <Check size={14} /> Aprovar
                      </Button>
                      <Button variant="secondary" className="h-8 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "rejected"} onClick={() => { setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key); setReason(""); }}>
                        <X size={14} />
                      </Button>
                    </div>
                  ) : image?.status === "generating" ? (
                    <Chip tone="info">{isQueued(image) ? "Na fila, aguardando processar" : "Gerando..."}</Chip>
                  ) : (
                    <span className="text-[11px]" style={{ color: "var(--muted)" }}>Prévia da categoria</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
```

E adicione, perto de `SLOTS` no topo do arquivo, a lista usada só pra preview/label (troca do antigo `REFERENCE_SLOTS`):

```ts
const REFERENCE_SLOTS: { key: string; label: string }[] = [
  { key: "5-referencia-1", label: "Referência 1" },
  { key: "6-referencia-2", label: "Referência 2" }
];
```

(Mantém o mesmo nome/formato de antes — só o USO muda, upload vira preview+status. Remova os imports que ficaram sem uso: `JSZip` continua em uso por `downloadAll`, mas `Link2`, `Trash2`, `Plus` do `lucide-react` podem ficar órfãos — confira com o linter no Step 3 e remova o que sobrar.)

- [ ] **Step 2: Rodar o lint pra achar import/variável órfã**

Run: `npm run lint`
Expected: erros de "declared but never used" apontando exatamente o que sobrou do upload manual (ex.: ícones não usados). Remova cada um.

- [ ] **Step 3: Rodar de novo até limpar**

Run: `npm run lint`
Expected: sem erro.

- [ ] **Step 4: Passar `categories`/`currentCategoryId` por `ProductImagesSection.tsx`**

Em `components/ProductImagesSection.tsx`, adicione as props na assinatura e repasse pro `ProductImagesPanel`:

```ts
export function ProductImagesSection({
  productId, productName, showReference, referenceInitialUrl, referencePhotos, referenceSelected,
  hasGallery, galleryImages, categories, currentCategoryId, ownInitial, useOwnInitial, imageGenApproved,
  readyForImages, aiReferenceSource, aiReferenceInitial, imageGenError
}: {
  // ...(props existentes)...
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
}) {
```

E no JSX:

```tsx
          {hasGallery && (approved || galleryImages.length > 0) && (
            <ProductImagesPanel productId={productId} productName={productName} images={galleryImages} categories={categories} currentCategoryId={currentCategoryId} />
          )}
```

- [ ] **Step 5: Passar de `app/products/[id]/page.tsx`**

No `include` da query principal do produto (perto de `images: { orderBy: { slot: "asc" } }`), adicione `categoryId: true` (já vem por padrão, mas confirme que o `select`/`include` do topo não restringe campos escalares — como é `include` completo, já vem). Adicione uma query para as categorias do projeto:

```ts
  const categories = product?.projectId
    ? await prisma.productCategory.findMany({
        where: { projectId: product.projectId },
        select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true },
        orderBy: { name: "asc" }
      })
    : [];
```

(Posicione logo depois do `if (!product) notFound();`, já que usa `product.projectId`.)

E no `<ProductImagesSection ... />`, adicione:

```tsx
                categories={categories}
                currentCategoryId={product.categoryId}
```

- [ ] **Step 6: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 7: Commit**

```bash
git add components/ProductImagesPanel.tsx components/ProductImagesSection.tsx "app/products/[id]/page.tsx"
git commit -m "feat(categorias): aba de Imagens troca upload manual de referencia por seletor de categoria"
```

---

## Task 9: API de gestão de categorias (CRUD + upload de foto por slot)

**Files:**
- Create: `app/api/projects/[id]/categories/route.ts`
- Create: `app/api/projects/[id]/categories/[categoryId]/route.ts`
- Create: `app/api/projects/[id]/categories/[categoryId]/photo/route.ts`
- Test: `tests/product-categories-crud-route.test.ts`
- Test: `tests/product-category-photo-route.test.ts`

**Interfaces:**
- Produces: `GET/POST /api/projects/[id]/categories`; `PATCH/DELETE /api/projects/[id]/categories/[categoryId]`; `POST /api/projects/[id]/categories/[categoryId]/photo` (body `{ slot: 1 | 2, file }` multipart OU `{ slot, url }` JSON).

- [ ] **Step 1: Escrever o teste do CRUD**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
const { projectFindUnique, categoryFindMany, categoryCreate, categoryUpdate, categoryDeleteMany, categoryFindUnique } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(), categoryFindMany: vi.fn(), categoryCreate: vi.fn(),
  categoryUpdate: vi.fn(), categoryDeleteMany: vi.fn(), categoryFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productCategory: { findMany: categoryFindMany, create: categoryCreate, update: categoryUpdate, deleteMany: categoryDeleteMany, findUnique: categoryFindUnique }
  }
}));

import { GET, POST } from "@/app/api/projects/[id]/categories/route";
import { PATCH, DELETE } from "@/app/api/projects/[id]/categories/[categoryId]/route";

const params = { params: Promise.resolve({ id: "proj1" }) };
const catParams = { params: Promise.resolve({ id: "proj1", categoryId: "cat1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
});

describe("GET/POST /api/projects/[id]/categories", () => {
  it("lista as categorias do projeto com contagem de produtos", async () => {
    categoryFindMany.mockResolvedValue([{ id: "cat1", name: "Iluminacao", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null, _count: { products: 3 } }]);
    const res = await GET(new Request("http://localhost/api"), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.categories[0].productCount).toBe(3);
  });

  it("cliente nao acessa (403)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await GET(new Request("http://localhost/api"), params);
    expect(res.status).toBe(403);
  });

  it("cria categoria com o nome informado", async () => {
    categoryCreate.mockResolvedValue({ id: "cat2", name: "Cozinha", needsExtraPhotos: true, referencePhoto1Url: null, referencePhoto2Url: null });
    const res = await POST(
      new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Cozinha" }) }),
      params
    );
    expect(res.status).toBe(200);
    expect(categoryCreate).toHaveBeenCalledWith({ data: { projectId: "proj1", name: "Cozinha" } });
  });

  it("sem nome, 400", async () => {
    const res = await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "" }) }), params);
    expect(res.status).toBe(400);
  });
});

describe("PATCH/DELETE /api/projects/[id]/categories/[categoryId]", () => {
  beforeEach(() => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1" });
  });

  it("renomeia e alterna needsExtraPhotos", async () => {
    categoryUpdate.mockResolvedValue({ id: "cat1", name: "Nova", needsExtraPhotos: false });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Nova", needsExtraPhotos: false }) }),
      catParams
    );
    expect(res.status).toBe(200);
    expect(categoryUpdate).toHaveBeenCalledWith({ where: { id: "cat1" }, data: { name: "Nova", needsExtraPhotos: false } });
  });

  it("categoria de outro projeto: 404", async () => {
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj-outro" });
    const res = await PATCH(new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" }), catParams);
    expect(res.status).toBe(404);
  });

  it("apaga a categoria (produtos ficam sem categoria via onDelete SetNull)", async () => {
    categoryDeleteMany.mockResolvedValue({ count: 1 });
    const res = await DELETE(new Request("http://localhost/api", { method: "DELETE" }), catParams);
    expect(res.status).toBe(200);
    expect(categoryDeleteMany).toHaveBeenCalledWith({ where: { id: "cat1" } });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-categories-crud-route.test.ts`
Expected: FAIL — as rotas não existem.

- [ ] **Step 3: Implementar `app/api/projects/[id]/categories/route.ts`**

```ts
import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

async function ensureAccess(projectId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return { error: NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 }) };
  }
  return { project };
}

// Categorias do projeto (operador/admin, nao cliente) - cada uma define a foto de
// referencia dos slots 5/6 de todos os produtos dela (ver /api/products/[id]/category).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;

  const categories = await prisma.productCategory.findMany({
    where: { projectId: id },
    select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true, _count: { select: { products: true } } },
    orderBy: { name: "asc" }
  });
  return NextResponse.json({
    ok: true,
    categories: categories.map((c) => ({ id: c.id, name: c.name, needsExtraPhotos: c.needsExtraPhotos, referencePhoto1Url: c.referencePhoto1Url, referencePhoto2Url: c.referencePhoto2Url, productCount: c._count.products }))
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;

  const body = await request.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome da categoria." }, { status: 400 });

  const category = await prisma.productCategory.create({ data: { projectId: id, name } });
  return NextResponse.json({ ok: true, category });
}
```

- [ ] **Step 4: Implementar `app/api/projects/[id]/categories/[categoryId]/route.ts`**

```ts
import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

async function ensureAccess(projectId: string, categoryId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return { error: NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 }) };
  }
  const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
  if (!category || category.projectId !== projectId) {
    return { error: NextResponse.json({ ok: false, error: "Categoria nao encontrada." }, { status: 404 }) };
  }
  return { project, category };
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const access = await ensureAccess(id, categoryId);
  if (access.error) return access.error;

  const body = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.needsExtraPhotos === "boolean") data.needsExtraPhotos = body.needsExtraPhotos;
  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  const category = await prisma.productCategory.update({ where: { id: categoryId }, data });
  return NextResponse.json({ ok: true, category });
}

// Apaga a categoria. Produtos que usavam ela ficam sem categoria (categoryId ->
// null, via onDelete: SetNull no schema) - nunca apaga produto nenhum.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const access = await ensureAccess(id, categoryId);
  if (access.error) return access.error;

  await prisma.productCategory.deleteMany({ where: { id: categoryId } });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 5: Rodar e confirmar que o CRUD passa**

Run: `npx vitest run tests/product-categories-crud-route.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 6: Escrever o teste da rota de foto**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente: (u: { role: string }) => u?.role === "cliente" }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
const { projectFindUnique, categoryFindUnique, categoryUpdate, productFindMany, productUpdate, imageUpsert } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(), categoryFindUnique: vi.fn(), categoryUpdate: vi.fn(),
  productFindMany: vi.fn(), productUpdate: vi.fn(), imageUpsert: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productCategory: { findUnique: categoryFindUnique, update: categoryUpdate },
    productReview: { findMany: productFindMany, update: productUpdate },
    productImage: { upsert: imageUpsert }
  }
}));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes: vi.fn(), normalizeImageUrl: (u: string) => u }));

import { POST } from "@/app/api/projects/[id]/categories/[categoryId]/photo/route";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";

const params = { params: Promise.resolve({ id: "proj1", categoryId: "cat1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: true, referencePhoto1Url: "https://cdn/old1.jpg", referencePhoto2Url: "https://cdn/old2.jpg" });
  categoryUpdate.mockResolvedValue({ id: "cat1" });
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/new1.jpg" } as never);
  productFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
});

function uploadRequest(slot: number, file: File) {
  const form = new FormData();
  form.append("slot", String(slot));
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}

describe("POST /api/projects/[id]/categories/[categoryId]/photo", () => {
  it("sobe a foto do slot 1, atualiza a categoria e regenera 5/6 de todos os produtos dela", async () => {
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(categoryUpdate).toHaveBeenCalledWith({ where: { id: "cat1" }, data: { referencePhoto1Url: "https://cdn/new1.jpg" } });
    expect(imageUpsert).toHaveBeenCalledTimes(4); // 2 produtos x 2 slots
  });

  it("slot invalido (nao 1 nem 2): 400", async () => {
    const res = await POST(uploadRequest(3, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 7: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-category-photo-route.test.ts`
Expected: FAIL — a rota não existe.

- [ ] **Step 8: Implementar `app/api/projects/[id]/categories/[categoryId]/photo/route.ts`**

```ts
import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

// Sobe (ou troca) a foto de referencia de UM dos 2 slots da categoria, e regenera
// os slots 5/6 de TODOS os produtos que usam essa categoria (mesmo upsert que
// /api/products/[id]/category faz por produto, aplicado em lote).
export async function POST(request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 });
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
  if (!category || category.projectId !== id) {
    return NextResponse.json({ ok: false, error: "Categoria nao encontrada." }, { status: 404 });
  }

  const contentType = request.headers.get("content-type") || "";
  let raw: Uint8Array;
  let mimeType: string;
  let ext: string;
  let slot: number;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    slot = Number(form.get("slot"));
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
    raw = new Uint8Array(await file.arrayBuffer());
    mimeType = file.type || "image/png";
    ext = EXT_BY_TYPE[file.type] || "png";
  } else {
    const body = await request.json().catch(() => ({}));
    slot = Number(body?.slot);
    const url = normalizeImageUrl(String(body?.url || ""));
    if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido." }, { status: 400 });
    const fetched = await fetchImageBytes(url);
    if (!fetched) return NextResponse.json({ ok: false, error: "Nao foi possivel baixar essa imagem." }, { status: 400 });
    raw = fetched.bytes;
    mimeType = fetched.contentType;
    ext = fetched.ext;
  }

  if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });

  const img = await normalizeForUpload(raw, mimeType, ext);
  const path = `${id}/categories/${categoryId}/${slot}-${Date.now()}.${img.ext}`;
  const up = await uploadImage(path, img.bytes, img.contentType);

  const field = slot === 1 ? "referencePhoto1Url" : "referencePhoto2Url";
  const updated = await prisma.productCategory.update({ where: { id: categoryId }, data: { [field]: up.publicUrl } });

  const photo1 = slot === 1 ? up.publicUrl : category.referencePhoto1Url;
  const photo2 = slot === 2 ? up.publicUrl : category.referencePhoto2Url;
  if (updated.needsExtraPhotos && photo1 && photo2) {
    const products = await prisma.productReview.findMany({ where: { categoryId }, select: { id: true } });
    const refs: [string, string] = [photo1, photo2];
    for (const product of products) {
      for (let i = 0; i < REFERENCE_SLOTS.length; i++) {
        const refSlot = REFERENCE_SLOTS[i];
        await prisma.productImage.upsert({
          where: { productReviewId_slot: { productReviewId: product.id, slot: refSlot } },
          create: { productReviewId: product.id, slot: refSlot, label: i === 0 ? "Referência 1" : "Referência 2", status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null },
          update: { status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null }
        });
      }
    }
  }

  return NextResponse.json({ ok: true, category: updated });
}
```

- [ ] **Step 9: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-category-photo-route.test.ts`
Expected: PASS (2 testes).

- [ ] **Step 10: Rodar a suíte completa e o typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: PASS / sem erros.

- [ ] **Step 11: Commit**

```bash
git add "app/api/projects/[id]/categories" tests/product-categories-crud-route.test.ts tests/product-category-photo-route.test.ts
git commit -m "feat(categorias): API de gestao de categorias (CRUD + foto por slot, regenera 5/6 em lote)"
```

---

## Task 10: Painel de gestão de categorias (UI)

**Files:**
- Create: `components/CategoriesPanel.tsx`
- Create: `app/categorias/page.tsx`
- Modify: `components/AppShell.tsx`

**Interfaces:**
- Consumes: `GET/POST /api/projects/[id]/categories`, `PATCH/DELETE /api/projects/[id]/categories/[categoryId]`, `POST /api/projects/[id]/categories/[categoryId]/photo` (Task 9).

- [ ] **Step 1: Criar a página `app/categorias/page.tsx`**

Modele em `app/precificacao/page.tsx` (mesmo padrão: exige projeto aberto, `AppShell`, `getCurrentProject`, redireciona cliente):

```tsx
import { AppShell } from "@/components/AppShell";
import { CategoriesPanel } from "@/components/CategoriesPanel";
import { Kicker, Panel } from "@/components/hud";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { redirect } from "next/navigation";

export default async function CategoriasPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");
  const currentProject = await getCurrentProject(user);

  const categories = currentProject
    ? await prisma.productCategory.findMany({
        where: { projectId: currentProject.id },
        select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true, _count: { select: { products: true } } },
        orderBy: { name: "asc" }
      })
    : [];

  return (
    <AppShell role={user.role}>
      <Kicker>CATEGORIAS</Kicker>
      <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Categorias e fotos de referência</h1>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        A IA classifica os produtos em categoria na importação. Aqui você ajusta o nome, define as 2 fotos de
        referência de cada uma (usadas nas imagens extras de todos os produtos dela) e marca as que não precisam.
      </p>
      {currentProject ? (
        <div className="mt-6">
          <CategoriesPanel
            projectId={currentProject.id}
            initialCategories={categories.map((c) => ({
              id: c.id, name: c.name, needsExtraPhotos: c.needsExtraPhotos,
              referencePhoto1Url: c.referencePhoto1Url, referencePhoto2Url: c.referencePhoto2Url,
              productCount: c._count.products
            }))}
          />
        </div>
      ) : (
        <Panel variant="flat" className="mt-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerenciar categorias.
        </Panel>
      )}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
```

- [ ] **Step 2: Criar `components/CategoriesPanel.tsx`**

Modele em `components/TeamsPanel.tsx` (tabela + form de criação + PATCH/DELETE por linha):

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Upload } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export type CategoryRow = {
  id: string;
  name: string;
  needsExtraPhotos: boolean;
  referencePhoto1Url: string | null;
  referencePhoto2Url: string | null;
  productCount: number;
};

export function CategoriesPanel({ projectId, initialCategories }: { projectId: string; initialCategories: CategoryRow[] }) {
  const router = useRouter();
  const [categories, setCategories] = useState(initialCategories);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function createCategory() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/categories`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar categoria.");
      setName("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar categoria.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleNeedsExtra(category: CategoryRow) {
    setBusyId(category.id);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ needsExtraPhotos: !category.needsExtraPhotos })
    });
    setBusyId(null);
    if (!res.ok) { setError("Falha ao atualizar categoria."); return; }
    router.refresh();
  }

  async function deleteCategory(category: CategoryRow) {
    if (!window.confirm(`Apagar a categoria "${category.name}"? Os produtos dela ficam sem categoria.`)) return;
    setBusyId(category.id);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) { setError("Falha ao apagar categoria."); return; }
    router.refresh();
  }

  async function uploadPhoto(category: CategoryRow, slot: 1 | 2, file: File) {
    setBusyId(category.id);
    setError(null);
    const form = new FormData();
    form.append("slot", String(slot));
    form.append("file", file);
    const res = await fetch(`/api/projects/${projectId}/categories/${category.id}/photo`, { method: "POST", body: form });
    setBusyId(null);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) { setError(data.error || "Falha ao subir a foto."); return; }
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-5 grid gap-3 rounded-card border p-4 sm:grid-cols-[2fr_auto]" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da categoria nova" />
        <Button onClick={createCategory} disabled={creating || !name.trim()}>{creating ? "Criando..." : "Criar categoria"}</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => (
          <Panel key={category.id} variant="flat" className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="font-semibold" style={{ color: "var(--ink)" }}>{category.name}</p>
              <button onClick={() => deleteCategory(category)} disabled={busyId === category.id} className="text-[color:var(--danger)]" title="Apagar categoria">
                <Trash2 size={15} />
              </button>
            </div>
            <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>{category.productCount} produto(s)</p>
            <label className="mb-3 flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
              <input type="checkbox" checked={!category.needsExtraPhotos} disabled={busyId === category.id} onChange={() => toggleNeedsExtra(category)} />
              Não precisa de fotos extra
            </label>
            {category.needsExtraPhotos && (
              <div className="grid grid-cols-2 gap-2">
                {([1, 2] as const).map((slot) => {
                  const url = slot === 1 ? category.referencePhoto1Url : category.referencePhoto2Url;
                  return (
                    <label key={slot} className="relative flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-control border text-center text-xs" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={url} alt={`Referência ${slot}`} className="h-full w-full rounded-control object-cover" />
                      ) : (
                        <>
                          <Upload size={16} />
                          <span>Referência {slot}</span>
                        </>
                      )}
                      <input type="file" accept="image/*" className="hidden" disabled={busyId === category.id}
                        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void uploadPhoto(category, slot, file); }} />
                    </label>
                  );
                })}
              </div>
            )}
            {category.needsExtraPhotos && (!category.referencePhoto1Url || !category.referencePhoto2Url) && (
              <Chip tone="warn">Faltam fotos</Chip>
            )}
          </Panel>
        ))}
        {!categories.length && (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma categoria ainda — importe uma planilha para a IA classificar, ou crie uma acima.</p>
        )}
      </div>
      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
```

- [ ] **Step 3: Adicionar o item de navegação**

Em `components/AppShell.tsx`, no mesmo grupo de `{ href: "/precificacao", label: "Precificação", icon: Tags }`, adicione logo abaixo:

```ts
      { href: "/categorias", label: "Categorias", icon: Tags }
```

(Reaproveite o ícone `Tags` já importado no arquivo — ou troque por outro já importado no topo do arquivo, se preferir um ícone diferente de Precificação.)

- [ ] **Step 4: Rodar o typecheck e o lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: sem erros.

- [ ] **Step 5: Testar manualmente no navegador**

Run: `npm run dev`, abrir `/categorias` com um projeto aberto, criar uma categoria, subir as 2 fotos, marcar/desmarcar "Não precisa de fotos extra", apagar uma categoria. Confirmar visualmente que segue as CSS custom properties (sem cor Tailwind hardcoded).

- [ ] **Step 6: Commit**

```bash
git add components/CategoriesPanel.tsx app/categorias/page.tsx components/AppShell.tsx
git commit -m "feat(categorias): painel de gestao de categorias (criar, renomear, fotos, toggle)"
```

---

## Task 11: Toggle de projeto "cadastro base"

**Files:**
- Modify: `app/api/projects/route.ts`
- Modify: `app/api/projects/[id]/route.ts`
- Modify: `components/ProjectsBoard.tsx`
- Test: `tests/projects-route-base-only.test.ts`

**Interfaces:**
- Produces: `POST /api/projects` aceita `baseOnly: boolean` no body; `PATCH /api/projects/[id]` aceita `{ baseOnly: boolean }`.

- [ ] **Step 1: Escrever o teste**

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isAdmin: () => false }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
const { projectCreate, projectFindUnique, projectUpdate } = vi.hoisted(() => ({ projectCreate: vi.fn(), projectFindUnique: vi.fn(), projectUpdate: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { create: projectCreate, findUnique: projectFindUnique, update: projectUpdate, findMany: vi.fn() } } }));

import { POST } from "@/app/api/projects/route";
import { PATCH } from "@/app/api/projects/[id]/route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
});

describe("POST /api/projects - baseOnly", () => {
  it("cria com baseOnly true quando informado", async () => {
    projectCreate.mockResolvedValue({ id: "p1" });
    await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "X", baseOnly: true }) }));
    expect(projectCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ baseOnly: true }) });
  });

  it("sem informar, nao manda baseOnly (usa o default do schema)", async () => {
    projectCreate.mockResolvedValue({ id: "p1" });
    await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "X" }) }));
    expect(projectCreate).toHaveBeenCalledWith({ data: expect.not.objectContaining({ baseOnly: expect.anything() }) });
  });
});

describe("PATCH /api/projects/[id] - baseOnly", () => {
  it("liga/desliga o toggle", async () => {
    projectFindUnique.mockResolvedValue({ id: "p1", ownerId: "u1" });
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectUpdate.mockResolvedValue({ id: "p1", baseOnly: true });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseOnly: true }) }),
      { params: Promise.resolve({ id: "p1" }) }
    );
    expect(res.status).toBe(200);
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { baseOnly: true } });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/projects-route-base-only.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Em `app/api/projects/route.ts`, no `POST`, depois de `const erp = normalizeErp(payload.erp);` adicione:

```ts
  const baseOnly = payload.baseOnly === true;
```

E troque o `data` do `create`:

```ts
  const project = await prisma.project.create({
    data: { name, description: description || null, ownerId: user.id, erp, ...(baseOnly ? { baseOnly: true } : {}) }
  });
```

Em `app/api/projects/[id]/route.ts`, no `PATCH`, adicione mais uma linha junto das outras checagens de `payload`:

```ts
  if (typeof payload.baseOnly === "boolean") data.baseOnly = payload.baseOnly;
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/projects-route-base-only.test.ts`
Expected: PASS (3 testes).

- [ ] **Step 5: UI — checkbox na criação e toggle no card**

Em `components/ProjectsBoard.tsx`:

1. Adicione o estado: `const [newBaseOnly, setNewBaseOnly] = useState(false);`
2. No `createProject`, inclua `baseOnly: newBaseOnly` no `body` do `fetch`, e resete `setNewBaseOnly(false)` junto de `setName("")`.
3. No form de criação, logo abaixo dos botões Bling/Olist, adicione:

```tsx
        <label className="mb-3 flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
          <input type="checkbox" checked={newBaseOnly} onChange={(e) => setNewBaseOnly(e.target.checked)} />
          Projeto apenas para cadastro base (só título e descrição, sem imagens)
        </label>
```

4. Adicione a função de toggle pós-criação (mesmo padrão de `toggleArchive`):

```ts
  async function toggleBaseOnly(projectId: string, baseOnly: boolean) {
    setBusyId(projectId);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseOnly: !baseOnly })
    });
    setBusyId(null);
    if (!response.ok) { setError("Falha ao atualizar o projeto."); return; }
    router.refresh();
  }
```

5. No card do tipo `ProjectCard` (adicione `baseOnly: boolean;` ao tipo — e no server component que monta esses cards, `app/projects/page.tsx`, inclua `baseOnly: project.baseOnly` no mapeamento), adicione um botão perto do de Arquivar:

```tsx
              <Button variant="ghost" className="px-3" onClick={() => toggleBaseOnly(card.id, card.baseOnly)} title="Alternar cadastro base (sem imagens)">
                {card.baseOnly ? "Cadastro base" : "Fluxo completo"}
              </Button>
```

- [ ] **Step 6: Repassar `baseOnly` no server component `app/projects/page.tsx`**

Localize onde `cards` é montado a partir de `prisma.project.findMany` (mesmo lugar que já mapeia `erp`, `archived`, etc.) e adicione `baseOnly: project.baseOnly` no objeto.

- [ ] **Step 7: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 8: Commit**

```bash
git add app/api/projects/route.ts "app/api/projects/[id]/route.ts" components/ProjectsBoard.tsx app/projects/page.tsx tests/projects-route-base-only.test.ts
git commit -m "feat(projetos): toggle 'apenas cadastro base' na criacao e no card do projeto"
```

---

## Task 12: Esconder a aba de Imagens em projeto `baseOnly`

**Files:**
- Modify: `app/products/[id]/page.tsx`

**Interfaces:**
- Consumes: `product.project.baseOnly` (precisa incluir `project: { select: { baseOnly: true, ... } }` na query principal, se ainda não vier).

- [ ] **Step 1: Confirmar que a query do produto traz `project.baseOnly`**

Na query principal (`prisma.productReview.findUnique`, topo do arquivo), confirme que o `include`/`select` de `project` (usado em outros pontos do arquivo pra `erp`, etc.) inclui `baseOnly`. Se o `project` vier via `include: { ... }` simples (todos os campos), já vem — se vier com `select` explícito, adicione `baseOnly: true`.

- [ ] **Step 2: Esconder a seção de Imagens**

Localize o bloco `<ProductImagesSection ... />` (dentro de `ProductReviewTabs` ou de uma aba equivalente) e envolva com a condição:

```tsx
{!product.project?.baseOnly && (
  <ProductImagesSection
    ...
  />
)}
```

Se a aba "Imagens" for um item de abas nomeado (verifique `ProductReviewTabs.tsx` — se as abas são uma lista de `{ id, label }` computada no `page.tsx`), remova a aba inteira da lista quando `product.project?.baseOnly` for `true`, em vez de só esconder o conteúdo (evita uma aba vazia clicável).

- [ ] **Step 3: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 4: Testar manualmente**

Run: `npm run dev` — criar um projeto com "cadastro base" marcado, importar 1 produto, abrir a página do produto e confirmar que a aba/seção de Imagens não aparece.

- [ ] **Step 5: Commit**

```bash
git add "app/products/[id]/page.tsx"
git commit -m "feat(projetos): esconde a aba de Imagens em projeto cadastro-base"
```

---

## Task 13: Verificação final

**Files:** nenhum (só validação).

- [ ] **Step 1: Suíte completa**

Run: `npx vitest run`
Expected: todos os arquivos passando (a contagem exata de arquivos/testes deve ser citada no HANDOFF.md, seguindo a convenção do repo).

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Lint**

Run: `npm run lint`
Expected: sem erros.

- [ ] **Step 4: Build**

Run: `npm run build`
Expected: build completo sem erro (roda `prisma generate` + `next build` — pega qualquer uso de tipo desatualizado do Prisma que o `tsc --noEmit` isolado não pegasse por causa de cache).

- [ ] **Step 5: Entrada em `lib/patch-notes.ts`**

Feature visível ao usuário final (operador nota categoria nova na aba de Imagens, painel de Categorias novo, exportação bloqueada por falta de foto). Adicione no TOPO do array `PATCH_NOTES`:

```ts
  {
    date: "YYYY-MM-DD", // data do commit desta task
    title: "Categorias de produto com fotos de referência",
    description: "A IA agora agrupa os produtos importados em categorias — cada categoria tem 2 fotos de referência próprias, usadas automaticamente nas imagens extras (antes era upload manual por produto). Projetos novos também passam a exigir o conjunto completo de fotos para exportar, a não ser que a categoria dispense fotos extra ou o projeto seja \"cadastro base\"."
  },
```

- [ ] **Step 6: Entrada em `HANDOFF.md`**

Nova seção no topo, resumindo: spec + plano seguidos, tasks 1-13, contagem final de arquivos/testes, decisão de escopo do gate de exportação (só bling-api/olist-api, não CSV nem n8n legado — ver nota da Task 6).

- [ ] **Step 7: Commit final**

```bash
git add lib/patch-notes.ts HANDOFF.md
git commit -m "docs: changelog e novidade de categorias de produto/fotos de referencia"
```
