# Foto de Referência Manual por Produto Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o produto sair do modo "categoria" e definir suas próprias 2 fotos de referência (slots 5/6), independentes da categoria, para os casos em que a foto compartilhada da categoria não serve pra aquele produto específico.

**Architecture:** Três campos novos em `ProductReview` (`manualReferenceMode`, `manualReferencePhoto1Url`, `manualReferencePhoto2Url`), mutuamente exclusivos com `categoryId`. Duas rotas novas (ligar/desligar o modo; subir ou escolher cada uma das 2 fotos) reaproveitam a mesma primitiva de upsert/clear de slot que hoje só existe embutida em `syncCategoryReferenceSlots` — extraída nesta leva para `upsertReferenceSlot`/`clearReferenceSlot`. O seletor de categoria do produto (`ProductImagesPanel.tsx`) ganha uma 3ª opção "Foto manual".

**Tech Stack:** Next.js App Router, Prisma/Postgres (Supabase), Vitest, TypeScript, React (client components).

## Global Constraints

- Campos novos em `ProductReview`: `manualReferenceMode Boolean @default(false)`, `manualReferencePhoto1Url String?`, `manualReferencePhoto2Url String?`.
- Estados mutuamente exclusivos: `categoryId` setado (categoria) XOR `manualReferenceMode` true (foto manual) XOR nenhum dos dois (sem categoria). Qualquer rota que mude um dos dois precisa garantir que o outro fica consistente.
- As URLs manuais NUNCA são apagadas por uma troca de modo — só sobrescritas por um novo upload/escolha em `POST manual-reference-photo`.
- No modo manual, cada slot (5 e 6) é independente — nunca "tudo ou nada" como a categoria.
- **CRÍTICO — banco de dados**: este repositório usa a mesma instância Postgres (Supabase) de produção tanto localmente quanto em produção — não existe banco de dev isolado. **Nenhuma tarefa deste plano deve rodar `npx prisma migrate dev`, `migrate deploy`, `migrate reset`, `db push` ou qualquer comando que se conecte ao banco.** A Tarefa 1 escreve o arquivo de migration à mão e roda só `npx prisma generate` (gera tipos do Prisma Client, não toca no banco). Aplicar a migration no banco real é uma etapa manual, fora deste plano, que exige confirmação explícita do usuário nomeando o comando exato e o host do `DATABASE_URL` — não a execute sozinho em nenhuma tarefa.
- Mensagens de erro e comentários em pt-BR, seguindo o tom já usado no restante do arquivo.
- CSS: só `var(--token)` (ex.: `var(--ink)`, `var(--muted)`, `var(--info)`), nunca cor Tailwind hardcoded — mesma convenção do resto do app.
- Sem suporte a modo manual em massa (`/products`, botão "Mudar categoria") nesta leva — só produto a produto.
- Sem endpoint de apagar/desfazer foto manual nesta leva — só sobrescrever com novo upload/escolha.

---

### Tarefa 1: Schema — campos de foto manual em ProductReview

**Files:**
- Modify: `prisma/schema.prisma:262-263`
- Create: `prisma/migrations/20260819090000_add_manual_reference_photo/migration.sql`

**Interfaces:**
- Produces: campos `ProductReview.manualReferenceMode: boolean`, `ProductReview.manualReferencePhoto1Url: string | null`, `ProductReview.manualReferencePhoto2Url: string | null` no Prisma Client gerado — consumidos pelas Tarefas 3, 4 e 6.

- [ ] **Step 1: Editar o schema**

Em `prisma/schema.prisma`, logo depois do campo `categoryId` (linha 262, comentário "Categoria classificada por IA..."), adicione:

```prisma
  categoryId         String?
  // Modo "foto manual": este produto sai do fluxo de categoria e define suas
  // proprias 2 fotos de referencia (slots 5/6), so pra ele - mutuamente
  // exclusivo com categoryId (nunca os dois setados ao mesmo tempo). As URLs
  // ficam guardadas mesmo trocando de modo, pra nao perder upload se o
  // operador voltar depois.
  manualReferenceMode      Boolean  @default(false)
  manualReferencePhoto1Url String?
  manualReferencePhoto2Url String?
```

(mantendo a linha `relationType String?` que já vem em seguida intacta).

- [ ] **Step 2: Escrever a migration à mão**

Crie o arquivo `prisma/migrations/20260819090000_add_manual_reference_photo/migration.sql`:

```sql
-- AlterTable
ALTER TABLE "ProductReview" ADD COLUMN     "manualReferenceMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manualReferencePhoto1Url" TEXT,
ADD COLUMN     "manualReferencePhoto2Url" TEXT;
```

- [ ] **Step 3: Gerar o Prisma Client (sem tocar no banco)**

Run: `npx prisma generate`
Expected: `✔ Generated Prisma Client` sem erro. Este comando só lê `schema.prisma` e gera código TypeScript — não abre conexão com o banco.

- [ ] **Step 4: Confirmar que nada quebrou**

Run: `npx tsc --noEmit`
Expected: mesmo resultado de antes desta tarefa (limpo, sem erros novos) — nada ainda usa os campos novos.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260819090000_add_manual_reference_photo
git commit -m "feat(schema): campos de foto de referencia manual em ProductReview"
```

---

### Tarefa 2: Helpers compartilhados de upsert/clear por slot

**Files:**
- Modify: `lib/product-category-images.ts`
- Test: `tests/product-category-images.test.ts`

**Interfaces:**
- Consumes: `REFERENCE_SLOTS` de `lib/image-roles.ts` (já existe: `["5-referencia-1", "6-referencia-2"] as const`).
- Produces: `upsertReferenceSlot(productId: string, slot: "5-referencia-1" | "6-referencia-2", url: string): Promise<void>` e `clearReferenceSlot(productId: string, slot: "5-referencia-1" | "6-referencia-2"): Promise<void>`, exportados de `lib/product-category-images.ts` — consumidos pelas Tarefas 3 e 4. `syncCategoryReferenceSlots` mantém a MESMA assinatura e comportamento externo de hoje (nenhum teste existente pode mudar).

- [ ] **Step 1: Escrever os testes que falham para as novas funções**

Adicione ao FINAL de `tests/product-category-images.test.ts` (mantendo tudo que já existe no arquivo intacto):

```typescript
describe("upsertReferenceSlot", () => {
  it("upsert do slot com a url de estilo, status generating, label Referencia 1", async () => {
    await upsertReferenceSlot("p1", "5-referencia-1", "https://cdn/foto.jpg");
    expect(imageUpsert).toHaveBeenCalledWith({
      where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
      create: { productReviewId: "p1", slot: "5-referencia-1", label: "Referência 1", status: "generating", styleReferenceUrl: "https://cdn/foto.jpg", rejectionReason: null, error: null },
      update: { status: "generating", styleReferenceUrl: "https://cdn/foto.jpg", rejectionReason: null, error: null }
    });
  });

  it("slot 6-referencia-2: label Referencia 2", async () => {
    await upsertReferenceSlot("p1", "6-referencia-2", "https://cdn/foto2.jpg");
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ label: "Referência 2", styleReferenceUrl: "https://cdn/foto2.jpg" }) })
    );
  });
});

describe("clearReferenceSlot", () => {
  it("remove so o slot informado, nao o outro", async () => {
    await clearReferenceSlot("p1", "5-referencia-1");
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "5-referencia-1" } });
  });
});
```

E troque a linha de import do topo do arquivo de:
```typescript
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";
```
para:
```typescript
import { syncCategoryReferenceSlots, upsertReferenceSlot, clearReferenceSlot } from "@/lib/product-category-images";
```

- [ ] **Step 2: Rodar os testes novos e confirmar que falham**

Run: `npx vitest run tests/product-category-images.test.ts`
Expected: FAIL — `upsertReferenceSlot`/`clearReferenceSlot` não existem ainda (erro de import/undefined).

- [ ] **Step 3: Extrair os helpers e refatorar `syncCategoryReferenceSlots` para usá-los**

Substitua o conteúdo INTEIRO de `lib/product-category-images.ts` por:

```typescript
import { prisma } from "@/lib/prisma";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

type ReferenceSlot = (typeof REFERENCE_SLOTS)[number];
type CategoryPhotoInfo = { needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null };

// Upsert de UM slot de referencia (5 ou 6) com a URL de estilo informada - volta
// pra "generating" (o worker de imagem processa a partir dai) e limpa
// rejeicao/erro anteriores. Primitiva compartilhada: o fluxo de categoria
// (syncCategoryReferenceSlots, so quando as 2 fotos estao definidas) e o modo
// "foto manual" (cada slot independente) usam a MESMA funcao.
export async function upsertReferenceSlot(productId: string, slot: ReferenceSlot, url: string): Promise<void> {
  const label = slot === REFERENCE_SLOTS[0] ? "Referência 1" : "Referência 2";
  await prisma.productImage.upsert({
    where: { productReviewId_slot: { productReviewId: productId, slot } },
    create: { productReviewId: productId, slot, label, status: "generating", styleReferenceUrl: url, rejectionReason: null, error: null },
    update: { status: "generating", styleReferenceUrl: url, rejectionReason: null, error: null }
  });
}

// Remove UM slot de referencia (5 ou 6) - nunca deixa foto orfa/desatualizada
// parada la.
export async function clearReferenceSlot(productId: string, slot: ReferenceSlot): Promise<void> {
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot } });
}

// Sincroniza os slots 5/6 (ProductImage) de UM produto com a categoria atual dele.
// Categoria com needsExtraPhotos e as 2 fotos configuradas: upsert dos 2 slots como
// "generating". Sem categoria, categoria sem needsExtraPhotos, ou faltando alguma
// das 2 fotos: remove os slots 5/6 existentes (nunca deixa foto de referencia
// desatualizada/orfa parada la).
// Reusado por: PATCH /api/products/[id]/category, classifyProductCategories
// (import), PATCH/DELETE /api/projects/[id]/categories/[categoryId] e o upload de
// foto da categoria - unico lugar que decide esse upsert/delete.
export async function syncCategoryReferenceSlots(productId: string, category: CategoryPhotoInfo | null): Promise<void> {
  if (category && category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[0], category.referencePhoto1Url);
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[1], category.referencePhoto2Url);
    return;
  }
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot: { in: [...REFERENCE_SLOTS] } } });
}
```

- [ ] **Step 4: Rodar os testes de novo e confirmar que passam**

Run: `npx vitest run tests/product-category-images.test.ts`
Expected: PASS — os 4 testes originais de `syncCategoryReferenceSlots` continuam passando sem alteração (regressão zero) e os 3 novos de `upsertReferenceSlot`/`clearReferenceSlot` passam.

- [ ] **Step 5: Rodar a suíte completa (garantir que ninguém mais quebrou)**

Run: `npx vitest run`
Expected: PASS em todos os arquivos (a refatoração é interna, nenhum outro consumidor de `syncCategoryReferenceSlots` muda de comportamento).

- [ ] **Step 6: Commit**

```bash
git add lib/product-category-images.ts tests/product-category-images.test.ts
git commit -m "refactor(categorias): extrai upsertReferenceSlot/clearReferenceSlot compartilhados"
```

---

### Tarefa 3: Rota de ligar/desligar o modo manual + exclusão mútua com categoria

**Files:**
- Create: `app/api/products/[id]/manual-reference-mode/route.ts`
- Test: `tests/product-manual-reference-mode-route.test.ts`
- Modify: `app/api/products/[id]/category/route.ts:42,45`
- Modify: `tests/product-category-route.test.ts`

**Interfaces:**
- Consumes: `upsertReferenceSlot`, `clearReferenceSlot` (Tarefa 2); `gateProjectMutation` de `lib/client-gate.ts`; `ensureProjectAccess` de `lib/project-context.ts`; `getSessionUser`/`isCliente` de `lib/session.ts`; `REFERENCE_SLOTS` de `lib/image-roles.ts`.
- Produces: `PATCH /api/products/[id]/manual-reference-mode` (body `{ enabled: boolean }`) — consumida pela Tarefa 5.

- [ ] **Step 1: Escrever o teste que falha para a rota nova**

Crie `tests/product-manual-reference-mode-route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate }, project: { findUnique: projectFindUnique } }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
const { upsertReferenceSlot, clearReferenceSlot } = vi.hoisted(() => ({ upsertReferenceSlot: vi.fn(), clearReferenceSlot: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ upsertReferenceSlot, clearReferenceSlot }));

import { PATCH } from "@/app/api/products/[id]/manual-reference-mode/route";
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
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
});

describe("PATCH /api/products/[id]/manual-reference-mode", () => {
  it("enabled true, com as 2 fotos manuais ja guardadas: upsert dos 2 slots, categoria limpa", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: "https://cdn/2.jpg" });
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferenceMode: true, categoryId: null } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/1.jpg");
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2", "https://cdn/2.jpg");
    expect(clearReferenceSlot).not.toHaveBeenCalled();
  });

  it("enabled true, sem nenhuma foto manual guardada ainda: limpa os 2 slots (nao upsert vazio)", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: null, manualReferencePhoto2Url: null });
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(200);
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("enabled true, so a foto 1 guardada: upsert do slot 5, clear do slot 6", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: null });
    await PATCH(body({ enabled: true }), params);
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/1.jpg");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
  });

  it("enabled false: limpa os 2 slots, nao mexe em categoryId", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: "https://cdn/2.jpg" });
    const res = await PATCH(body({ enabled: false }), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferenceMode: false, categoryId: undefined } });
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem tocar em nada", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: null, manualReferencePhoto2Url: null });
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("usuario role cliente: 403, nao consulta nem toca em nada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(403);
    expect(productFindUnique).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-manual-reference-mode-route.test.ts`
Expected: FAIL — o arquivo `app/api/products/[id]/manual-reference-mode/route.ts` ainda não existe.

- [ ] **Step 3: Criar a rota**

Crie `app/api/products/[id]/manual-reference-mode/route.ts`:

```typescript
import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertReferenceSlot, clearReferenceSlot } from "@/lib/product-category-images";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, manualReferencePhoto1Url: true, manualReferencePhoto2Url: true }
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Liga/desliga o modo "foto manual" (slots 5/6 definidos so para este produto,
// fora da categoria - mutuamente exclusivo com categoryId). Ligar limpa a
// categoria e reaplica as fotos manuais ja guardadas (se houver, cada slot
// independente); desligar limpa os slots 5/6 (nao apaga as URLs manuais
// guardadas - ficam prontas se o operador voltar pro modo manual depois).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const enabled = Boolean(body?.enabled);

  await prisma.productReview.update({
    where: { id },
    data: { manualReferenceMode: enabled, categoryId: enabled ? null : undefined }
  });

  if (enabled) {
    if (product.manualReferencePhoto1Url) await upsertReferenceSlot(id, REFERENCE_SLOTS[0], product.manualReferencePhoto1Url);
    else await clearReferenceSlot(id, REFERENCE_SLOTS[0]);
    if (product.manualReferencePhoto2Url) await upsertReferenceSlot(id, REFERENCE_SLOTS[1], product.manualReferencePhoto2Url);
    else await clearReferenceSlot(id, REFERENCE_SLOTS[1]);
  } else {
    await clearReferenceSlot(id, REFERENCE_SLOTS[0]);
    await clearReferenceSlot(id, REFERENCE_SLOTS[1]);
  }

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-manual-reference-mode-route.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 5: Garantir exclusão mútua no outro sentido — categoria sempre limpa o modo manual**

Em `app/api/products/[id]/category/route.ts`, troque as duas linhas de update (linhas 42 e 45):

De:
```typescript
    await prisma.productReview.update({ where: { id }, data: { categoryId } });
```
Para:
```typescript
    await prisma.productReview.update({ where: { id }, data: { categoryId, manualReferenceMode: false } });
```

E de:
```typescript
    await prisma.productReview.update({ where: { id }, data: { categoryId: null } });
```
Para:
```typescript
    await prisma.productReview.update({ where: { id }, data: { categoryId: null, manualReferenceMode: false } });
```

- [ ] **Step 6: Adicionar teste de regressão pra exclusão mútua**

Em `tests/product-category-route.test.ts`, adicione dentro do `describe("PATCH /api/products/[id]/category", ...)`, depois do teste `"categoryId null: limpa a categoria e remove os slots 5/6"`:

```typescript
  it("trocar de categoria sempre desliga o modo manual (exclusao mutua)", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
    categoryFindUnique.mockResolvedValue({ id: "cat1", projectId: "proj1", needsExtraPhotos: false, referencePhoto1Url: null, referencePhoto2Url: null });
    await PATCH(body({ categoryId: "cat1" }), params);
    const { prisma } = await import("@/lib/prisma");
    expect(prisma.productReview.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1", manualReferenceMode: false } });
  });
```

- [ ] **Step 7: Rodar os testes da rota de categoria e confirmar que passam**

Run: `npx vitest run tests/product-category-route.test.ts`
Expected: PASS (7 testes — os 6 originais + o novo).

- [ ] **Step 8: Rodar a suíte completa**

Run: `npx vitest run`
Expected: PASS em todos os arquivos.

- [ ] **Step 9: Commit**

```bash
git add app/api/products/[id]/manual-reference-mode tests/product-manual-reference-mode-route.test.ts app/api/products/[id]/category/route.ts tests/product-category-route.test.ts
git commit -m "feat(produtos): rota de ligar/desligar modo foto manual, exclusao mutua com categoria"
```

---

### Tarefa 4: Rota de upload/escolha de cada foto manual

**Files:**
- Create: `app/api/products/[id]/manual-reference-photo/route.ts`
- Test: `tests/product-manual-reference-photo-route.test.ts`

**Interfaces:**
- Consumes: `upsertReferenceSlot` (Tarefa 2); `uploadImage` de `lib/supabase-storage.ts`; `normalizeForUpload` de `lib/image-normalize.ts`; `fetchImageBytes`/`normalizeImageUrl` de `lib/image-rehost.ts`; `gateProjectMutation`; `ensureProjectAccess`; `getSessionUser`/`isCliente`; `REFERENCE_SLOTS`.
- Produces: `POST /api/products/[id]/manual-reference-photo` — multipart `{ slot: "1"|"2", file }` OU JSON `{ slot: 1|2, sourceUrl: string }` — consumida pela Tarefa 5.

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/product-manual-reference-photo-route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate }, project: { findUnique: projectFindUnique } }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes: vi.fn(), normalizeImageUrl: (u: string) => u }));
const { upsertReferenceSlot } = vi.hoisted(() => ({ upsertReferenceSlot: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ upsertReferenceSlot }));

import { POST } from "@/app/api/products/[id]/manual-reference-photo/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes } from "@/lib/image-rehost";

const params = { params: Promise.resolve({ id: "p1" }) };

function uploadRequest(slot: number, file: File) {
  const form = new FormData();
  form.append("slot", String(slot));
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}
function urlRequest(slot: number, sourceUrl: string) {
  return new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot, sourceUrl }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferenceMode: true });
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/manual1.jpg" } as never);
});

describe("POST /api/products/[id]/manual-reference-photo", () => {
  it("upload de arquivo no slot 1: sobe, grava manualReferencePhoto1Url, upserta o slot 5", async () => {
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferencePhoto1Url: "https://cdn/manual1.jpg" } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/manual1.jpg");
  });

  it("upload de arquivo no slot 2: grava manualReferencePhoto2Url, upserta o slot 6", async () => {
    const res = await POST(uploadRequest(2, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferencePhoto2Url: "https://cdn/manual1.jpg" } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2", "https://cdn/manual1.jpg");
  });

  it("escolher foto do anuncio via sourceUrl: baixa, re-hospeda, grava e upserta", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" } as never);
    const res = await POST(urlRequest(1, "https://ml.com/foto-anuncio.jpg"), params);
    expect(res.status).toBe(200);
    expect(fetchImageBytes).toHaveBeenCalledWith("https://ml.com/foto-anuncio.jpg");
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/manual1.jpg");
  });

  it("sourceUrl que nao baixa: 400, nao grava nada", async () => {
    vi.mocked(fetchImageBytes).mockResolvedValue(null);
    const res = await POST(urlRequest(1, "https://ml.com/foto-quebrada.jpg"), params);
    expect(res.status).toBe(400);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("slot invalido: 400, nao sobe nada", async () => {
    const res = await POST(uploadRequest(3, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("produto fora do modo manual: 400, nao sobe nada", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferenceMode: false });
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem subir nada", async () => {
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("usuario role cliente: 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await POST(uploadRequest(1, new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(403);
    expect(productFindUnique).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-manual-reference-photo-route.test.ts`
Expected: FAIL — a rota ainda não existe.

- [ ] **Step 3: Criar a rota**

Crie `app/api/products/[id]/manual-reference-photo/route.ts`:

```typescript
import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertReferenceSlot } from "@/lib/product-category-images";

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, manualReferenceMode: true }
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Sobe (upload) ou escolhe (sourceUrl - uma das fotos do anuncio ML vinculado) UMA
// das 2 fotos de referencia manuais do produto - so funciona com o produto no modo
// "foto manual" (ver PATCH manual-reference-mode). Grava a URL em
// manualReferencePhoto1Url/2Url e upserta o slot 5/6 correspondente (mesma
// primitiva que o fluxo de categoria usa).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  if (!product.manualReferenceMode) {
    return NextResponse.json({ ok: false, error: "Produto nao esta no modo foto manual." }, { status: 400 });
  }
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const projectId = product.projectId || "sem-projeto";
  const contentType = request.headers.get("content-type") || "";
  let slot: number;
  let photoUrl: string;

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      slot = Number(form.get("slot"));
      if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
      const raw = new Uint8Array(await file.arrayBuffer());
      const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
      const path = `${projectId}/${id}/manual-reference-${slot}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      photoUrl = `${up.publicUrl}?t=${Date.now()}`;
    } else {
      const body = await request.json().catch(() => ({}));
      slot = Number(body?.slot);
      if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });
      const url = normalizeImageUrl(String(body?.sourceUrl || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe uma foto valida." }, { status: 400 });
      const fetched = await fetchImageBytes(url);
      if (!fetched) return NextResponse.json({ ok: false, error: "Nao foi possivel baixar essa imagem." }, { status: 400 });
      const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
      const path = `${projectId}/${id}/manual-reference-${slot}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      photoUrl = `${up.publicUrl}?t=${Date.now()}`;
    }

    const field = slot === 1 ? "manualReferencePhoto1Url" : "manualReferencePhoto2Url";
    await prisma.productReview.update({ where: { id }, data: { [field]: photoUrl } });
    await upsertReferenceSlot(id, REFERENCE_SLOTS[slot - 1], photoUrl);

    return NextResponse.json({ ok: true, [field]: photoUrl });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const humano = /FormData|body/i.test(msg)
      ? "Falha ao receber a foto (envio interrompido ou arquivo grande demais). Tente de novo com um arquivo menor."
      : msg || "Falha ao salvar a foto.";
    return NextResponse.json({ ok: false, error: humano }, { status: 500 });
  }
}
```

- [ ] **Step 4: Rodar e confirmar que passa**

Run: `npx vitest run tests/product-manual-reference-photo-route.test.ts`
Expected: PASS (8 testes).

- [ ] **Step 5: Rodar a suíte completa**

Run: `npx vitest run`
Expected: PASS em todos os arquivos.

- [ ] **Step 6: Commit**

```bash
git add app/api/products/[id]/manual-reference-photo tests/product-manual-reference-photo-route.test.ts
git commit -m "feat(produtos): rota de upload/escolha de cada foto de referencia manual"
```

---

### Tarefa 5: UI — seletor de 3 vias + caixinhas de foto manual em ProductImagesPanel

**Files:**
- Modify: `components/ProductImagesPanel.tsx`

**Interfaces:**
- Consumes: `PATCH /api/products/[id]/manual-reference-mode` (Tarefa 3), `POST /api/products/[id]/manual-reference-photo` (Tarefa 4).
- Produces: `ProductImagesPanel` passa a exigir 4 props novas — `manualReferenceMode: boolean`, `manualReferencePhoto1Url: string | null`, `manualReferencePhoto2Url: string | null`, `referencePhotos: string[]` — consumidas (fornecidas) pela Tarefa 6. **Esta tarefa termina com erro esperado de `tsc`** (`ProductImagesSection.tsx` ainda não passa essas props) — normal, resolvido na Tarefa 6.

- [ ] **Step 1: Adicionar as props novas na assinatura do componente**

Em `components/ProductImagesPanel.tsx`, troque a assinatura da função (linhas 70-78) de:

```typescript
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

Para:

```typescript
export function ProductImagesPanel({
  productId, productName, images: initialImages, categories, currentCategoryId,
  manualReferenceMode, manualReferencePhoto1Url, manualReferencePhoto2Url, referencePhotos
}: {
  productId: string;
  productName?: string;
  images: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
  manualReferenceMode: boolean;
  manualReferencePhoto1Url: string | null;
  manualReferencePhoto2Url: string | null;
  referencePhotos: string[];
}) {
```

- [ ] **Step 2: Adicionar o estado local do modo manual**

Logo depois da linha `const [savingCategory, setSavingCategory] = useState(false);` (linha 92), adicione:

```typescript
  const [manualMode, setManualModeFlag] = useState(manualReferenceMode);
  const [manualPhoto1, setManualPhoto1] = useState(manualReferencePhoto1Url);
  const [manualPhoto2, setManualPhoto2] = useState(manualReferencePhoto2Url);
  const [manualBusySlot, setManualBusySlot] = useState<1 | 2 | null>(null);
  const [pickerSlot, setPickerSlot] = useState<1 | 2 | null>(null);
```

- [ ] **Step 3: Adicionar as funções de ligar/desligar o modo e subir/escolher foto**

Logo depois do fechamento da função `changeCategory` (depois da linha `}` que fecha ela, antes de `const selectedCategory = ...`), adicione:

```typescript
  // Liga/desliga o modo "foto manual" - PATCH separado de changeCategory porque
  // nao troca categoryId por outro categoryId, troca por um modo diferente.
  async function toggleManualMode(enabled: boolean) {
    setSavingCategory(true);
    setManualModeFlag(enabled);
    if (enabled) setCategoryId(null);
    try {
      const response = await fetch(`/api/products/${productId}/manual-reference-mode`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atualizar o modo de foto.");
      await refresh();
    } catch (error) {
      setManualModeFlag(!enabled);
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao atualizar o modo de foto." });
    } finally {
      setSavingCategory(false);
    }
  }

  async function uploadManualPhoto(slot: 1 | 2, file: File) {
    setManualBusySlot(slot);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("slot", String(slot));
      form.append("file", file);
      const response = await fetch(`/api/products/${productId}/manual-reference-photo`, { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao enviar a foto.");
      if (slot === 1) setManualPhoto1(data.manualReferencePhoto1Url);
      else setManualPhoto2(data.manualReferencePhoto2Url);
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao enviar a foto." });
    } finally {
      setManualBusySlot(null);
    }
  }

  async function chooseManualPhoto(slot: 1 | 2, sourceUrl: string) {
    setManualBusySlot(slot);
    setPickerSlot(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/manual-reference-photo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot, sourceUrl })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao definir a foto.");
      if (slot === 1) setManualPhoto1(data.manualReferencePhoto1Url);
      else setManualPhoto2(data.manualReferencePhoto2Url);
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao definir a foto." });
    } finally {
      setManualBusySlot(null);
    }
  }
```

E, dentro de `changeCategory` (a função existente), logo depois de `setCategoryId(nextId);`, adicione `setManualModeFlag(false);` — escolher uma categoria (ou "sem categoria") sempre sai do modo manual localmente também, refletindo o que a rota já garante no backend (Tarefa 3, Step 5):

```typescript
  async function changeCategory(next: string) {
    const nextId = next || null;
    setSavingCategory(true);
    setCategoryId(nextId);
    setManualModeFlag(false);
    try {
```

- [ ] **Step 4: Trocar o `<select>` para incluir a opção "Foto manual" e despachar pro handler certo**

Troque (linhas 487-500):

```typescript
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
```

Para:

```typescript
          <select
            className="mt-1 h-9 w-full max-w-xs rounded-control border px-2 text-sm"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            value={manualMode ? "manual" : categoryId ?? ""}
            disabled={savingCategory}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "manual") void toggleManualMode(true);
              else void changeCategory(value);
            }}
          >
            <option value="">Sem categoria</option>
            <option value="manual">Foto manual</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}{!category.needsExtraPhotos ? " (sem fotos extra)" : ""}
              </option>
            ))}
          </select>
```

- [ ] **Step 5: Ramificar o texto de ajuda e o grid pro modo manual**

Troque o bloco condicional (linhas 502-565, do `{!selectedCategory ? (` até o `)}` que fecha o grid) — adicione o `manualMode` como PRIMEIRO ramo, antes de `!selectedCategory`:

```typescript
        {manualMode ? (
          <p className="mt-2 text-xs" style={{ color: "var(--info)" }}>Modo foto manual ativo — defina as 2 fotos abaixo, valem só para este produto.</p>
        ) : !selectedCategory ? (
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
                    ) : image?.status === "error" ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--danger)" }}>
                        <X size={20} />
                        <span>Erro ao gerar</span>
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
                  ) : image?.status === "error" ? (
                    <Button
                      variant="secondary"
                      className="h-8 w-full px-2 text-xs"
                      disabled={savingCategory}
                      onClick={() => changeCategory(categoryId ?? "")}
                    >
                      <RefreshCw size={13} /> Tentar de novo
                    </Button>
                  ) : (
                    <span className="text-[11px]" style={{ color: "var(--muted)" }}>Prévia da categoria</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {manualMode && (
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {REFERENCE_SLOTS.map((slotDef, index) => {
              const slotNum = (index + 1) as 1 | 2;
              const image = bySlot.get(slotDef.key);
              const manualUrl = slotNum === 1 ? manualPhoto1 : manualPhoto2;
              const busy = manualBusySlot === slotNum;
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
                    ) : manualUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={manualUrl} alt="Foto manual" className="h-full w-full object-cover opacity-60" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--muted)" }}>
                        <ImageIcon size={20} />
                        <span>Sem foto</span>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>
                  <label
                    className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-control border px-2 py-1.5 text-xs font-medium hover:bg-[color:var(--line)]"
                    style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Enviar foto
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void uploadManualPhoto(slotNum, file);
                      }}
                    />
                  </label>
                  {referencePhotos.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPickerSlot(pickerSlot === slotNum ? null : slotNum)}
                      className="text-xs font-medium hover:underline"
                      style={{ color: "var(--info)" }}
                    >
                      Escolher do anúncio
                    </button>
                  )}
                  {pickerSlot === slotNum && (
                    <div className="grid grid-cols-4 gap-1 rounded-control border p-1.5" style={{ borderColor: "var(--line)" }}>
                      {referencePhotos.map((url) => (
                        <button
                          type="button"
                          key={url}
                          onClick={() => void chooseManualPhoto(slotNum, url)}
                          className="aspect-square overflow-hidden rounded-control border"
                          style={{ borderColor: "var(--line)" }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={url} alt="" className="h-full w-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
```

Note que o grid da categoria (o `else` de `manualMode ? ... : (...)`) só aparece quando `!manualMode`, e o grid manual só aparece quando `manualMode` — os dois nunca renderizam juntos.

- [ ] **Step 6: Rodar o typecheck e confirmar o erro ESPERADO**

Run: `npx tsc --noEmit`
Expected: FALHA com exatamente um erro, em `components/ProductImagesSection.tsx`, dizendo que faltam as props `manualReferenceMode`, `manualReferencePhoto1Url`, `manualReferencePhoto2Url`, `referencePhotos` na chamada de `<ProductImagesPanel>`. Esse é o estado intermediário esperado — resolvido na Tarefa 6.

- [ ] **Step 7: Rodar a suíte de testes (nenhum teste cobre este arquivo hoje, deve continuar passando)**

Run: `npx vitest run`
Expected: PASS em todos os arquivos (não há testes unitários pra `ProductImagesPanel.tsx` nesta base — mesma situação de antes desta tarefa).

- [ ] **Step 8: Commit**

```bash
git add components/ProductImagesPanel.tsx
git commit -m "feat(produtos): seletor de foto manual + caixinhas de upload/escolha em ProductImagesPanel"
```

---

### Tarefa 6: Fiar as props ponta a ponta (ProductImagesSection + página do produto)

**Files:**
- Modify: `components/ProductImagesSection.tsx:18-53,210`
- Modify: `app/products/[id]/page.tsx:448-469`

**Interfaces:**
- Consumes: props novas de `ProductImagesPanel` (Tarefa 5); campos `product.manualReferenceMode`, `product.manualReferencePhoto1Url`, `product.manualReferencePhoto2Url` do Prisma Client (Tarefa 1) — já vêm no `product` carregado por `findUnique({ ..., include: {...} })` em `app/products/[id]/page.tsx:33`, que não usa `select` (traz todos os campos escalares automaticamente).

- [ ] **Step 1: Repassar `referencePhotos` e as 3 props de foto manual em `ProductImagesSection.tsx`**

Troque a assinatura da função (linhas 18-53) de:

```typescript
export function ProductImagesSection({
  productId,
  productName,
  showReference,
  referenceInitialUrl,
  referencePhotos,
  referenceSelected,
  hasGallery,
  galleryImages,
  categories,
  currentCategoryId,
  ownInitial,
  useOwnInitial,
  imageGenApproved,
  readyForImages,
  aiReferenceSource,
  aiReferenceInitial,
  imageGenError
}: {
  productId: string;
  productName: string;
  showReference: boolean;
  referenceInitialUrl: string | null;
  referencePhotos: string[];
  referenceSelected: string[];
  hasGallery: boolean;
  galleryImages: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
  ownInitial: string[];
  useOwnInitial: boolean;
  imageGenApproved: boolean;
  readyForImages: boolean;
  aiReferenceSource: string | null;
  aiReferenceInitial: string[];
  imageGenError: string | null;
}) {
```

Para (adiciona `manualReferenceMode`, `manualReferencePhoto1Url`, `manualReferencePhoto2Url` — `referencePhotos` já existia, só passa a ser repassada pra baixo também):

```typescript
export function ProductImagesSection({
  productId,
  productName,
  showReference,
  referenceInitialUrl,
  referencePhotos,
  referenceSelected,
  hasGallery,
  galleryImages,
  categories,
  currentCategoryId,
  manualReferenceMode,
  manualReferencePhoto1Url,
  manualReferencePhoto2Url,
  ownInitial,
  useOwnInitial,
  imageGenApproved,
  readyForImages,
  aiReferenceSource,
  aiReferenceInitial,
  imageGenError
}: {
  productId: string;
  productName: string;
  showReference: boolean;
  referenceInitialUrl: string | null;
  referencePhotos: string[];
  referenceSelected: string[];
  hasGallery: boolean;
  galleryImages: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
  manualReferenceMode: boolean;
  manualReferencePhoto1Url: string | null;
  manualReferencePhoto2Url: string | null;
  ownInitial: string[];
  useOwnInitial: boolean;
  imageGenApproved: boolean;
  readyForImages: boolean;
  aiReferenceSource: string | null;
  aiReferenceInitial: string[];
  imageGenError: string | null;
}) {
```

- [ ] **Step 2: Repassar pra `<ProductImagesPanel>`**

Troque (linha 210):

```typescript
            <ProductImagesPanel productId={productId} productName={productName} images={galleryImages} categories={categories} currentCategoryId={currentCategoryId} />
```

Para:

```typescript
            <ProductImagesPanel
              productId={productId}
              productName={productName}
              images={galleryImages}
              categories={categories}
              currentCategoryId={currentCategoryId}
              manualReferenceMode={manualReferenceMode}
              manualReferencePhoto1Url={manualReferencePhoto1Url}
              manualReferencePhoto2Url={manualReferencePhoto2Url}
              referencePhotos={referencePhotos}
            />
```

- [ ] **Step 3: Passar os campos do produto em `app/products/[id]/page.tsx`**

Troque (linhas 448-464):

```typescript
                <ProductImagesSection
                  productId={product.id}
                  productName={product.originalName}
                  showReference={false}
                  referenceInitialUrl={product.manualPhotoUrl}
                  referencePhotos={photoImageUrls}
                  referenceSelected={fromJsonString<string[]>(product.referencePhotoUrls, [])}
                  hasGallery={Boolean(linkedCandidate || product.manualPhotoUrl || product.images.length > 0 || aiReferenceImages.length > 0)}
                  galleryImages={product.images.map((image) => ({
                    slot: image.slot,
                    label: image.label,
                    status: image.status,
                    publicUrl: image.publicUrl,
                    updatedAt: image.updatedAt.toISOString()
                  }))}
                  categories={categories}
                  currentCategoryId={product.categoryId}
```

Para:

```typescript
                <ProductImagesSection
                  productId={product.id}
                  productName={product.originalName}
                  showReference={false}
                  referenceInitialUrl={product.manualPhotoUrl}
                  referencePhotos={photoImageUrls}
                  referenceSelected={fromJsonString<string[]>(product.referencePhotoUrls, [])}
                  hasGallery={Boolean(linkedCandidate || product.manualPhotoUrl || product.images.length > 0 || aiReferenceImages.length > 0)}
                  galleryImages={product.images.map((image) => ({
                    slot: image.slot,
                    label: image.label,
                    status: image.status,
                    publicUrl: image.publicUrl,
                    updatedAt: image.updatedAt.toISOString()
                  }))}
                  categories={categories}
                  currentCategoryId={product.categoryId}
                  manualReferenceMode={product.manualReferenceMode}
                  manualReferencePhoto1Url={product.manualReferencePhoto1Url}
                  manualReferencePhoto2Url={product.manualReferencePhoto2Url}
```

(As demais props depois de `currentCategoryId` — `ownInitial`, `useOwnInitial`, etc. — continuam intactas, só ganham as 3 linhas novas antes delas.)

- [ ] **Step 4: Rodar o typecheck e confirmar que o erro da Tarefa 5 sumiu**

Run: `npx tsc --noEmit`
Expected: PASS, limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa**

Run: `npx vitest run`
Expected: PASS em todos os arquivos.

- [ ] **Step 6: Commit**

```bash
git add components/ProductImagesSection.tsx "app/products/[id]/page.tsx"
git commit -m "feat(produtos): fia as props de foto manual ate a pagina do produto"
```

---

## Depois de terminar

Nenhuma tarefa deste plano aplica a migration no banco. Antes de o usuário conseguir testar a feature localmente (ou em qualquer ambiente), a migration `20260819090000_add_manual_reference_photo` precisa ser aplicada na instância Postgres real — pare aqui e peça confirmação explícita ao usuário nomeando o comando exato (ex.: `npx prisma migrate deploy`) e o host do `DATABASE_URL` antes de rodá-lo, seguindo a mesma regra que já vale pro resto deste projeto.
