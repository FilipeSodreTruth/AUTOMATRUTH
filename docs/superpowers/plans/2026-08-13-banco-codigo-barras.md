# Banco de código de barras interno + log de uso por projeto - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao AutomaTruth um pool próprio de códigos de barra (EAN comprados pela empresa) que um operador pode atribuir manualmente a um produto sem GTIN de fábrica, com log de quem usou quantos códigos por projeto.

**Architecture:** Uma tabela nova (`BarcodePoolCode`) serve como pool E log ao mesmo tempo — cada código muda de `available` pra `assigned` uma única vez, permanentemente, então uma linha por código já é o próprio registro do evento (sem duplicar em duas tabelas). Uma rota nova (`POST /api/products/[id]/barcode/assign`) atribui o próximo código disponível a um produto, chamada por um botão novo em `ProductSheetDataPanel.tsx`. Uma rota admin (`POST /api/admin/barcodes/import`) importa lotes de código colados/colados de planilha. `app/settings/page.tsx` ganha um painel admin novo (`BarcodePoolPanel`) com o formulário de importação e a tabela de consumo por projeto.

**Tech Stack:** Next.js App Router (route handlers + client components), Prisma/Postgres, TypeScript, Vitest.

## Global Constraints

- Pool **único e compartilhado** entre todos os projetos — nunca lote reservado por cliente.
- Atribuição é **manual** (botão explícito) — nunca automática no momento da exportação.
- Qualquer operador com acesso ao projeto pode atribuir — **não é admin-only**.
- Código atribuído é **permanente**: nunca volta pro pool, mesmo se o produto for excluído ou o GTIN for sobrescrito depois por um valor real do fornecedor.
- Importação de código novo é **admin-only**, via tela (colar lista), não script avulso.
- Contador de estoque baixo é só visual (limiar 50), sem notificação ativa.
- Sem checksum EAN real na validação — só formato (`\d{8,14}` após normalizar espaços/hífens).
- Sem teste de componente `.tsx` dedicado (sem infraestrutura de teste de componente React no repo, decisão já confirmada em specs/plans anteriores) — cobertura via `tsc --noEmit` e checagem manual/leitura.

---

### Task 1: Schema — model `BarcodePoolCode` + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Migration gerada: `prisma/migrations/<timestamp>_add_barcode_pool_code/`

**Interfaces:**
- Consumes: nada novo.
- Produces: `prisma.barcodePoolCode` — model com campos `id, code, status ("available"|"assigned"), importedAt, importedBy, assignedAt, assignedProductReviewId, assignedProductSku, assignedProjectId, assignedProjectName, assignedByUserId, assignedByUserEmail`. Usado pelas Tasks 3 e 4.

- [ ] **Step 1: Adicionar o model ao schema**

Em `prisma/schema.prisma`, logo depois do fim do model `PaidImageLog` (antes de `model MercadoLivreCandidate {`):

```prisma
model PaidImageLog {
  id              String   @id @default(cuid())
  source          String   @default("worker") // worker | backfill
  backfillKey     String?  @unique // ProductImage.id na importacao historica (idempotencia)
  productReviewId String?
  productName     String?
  sku             String?
  slot            String
  projectId       String?
  projectName     String?
  userId          String?  // dono do projeto NO MOMENTO da geracao
  userEmail       String?
  teamId          String?
  teamName        String?
  keyEnvVar       String?  // env da chave OpenAI que pagou a chamada
  model           String
  quality         String
  costUsd         Float    // estimateImageUsd no momento da chamada
  tokensTotal     Int?
  tokensInput     Int?
  tokensOutput    Int?
  createdAt       DateTime @default(now())

  @@index([teamId, createdAt])
  @@index([userId, createdAt])
  @@index([createdAt])
}

model MercadoLivreCandidate {
```

vira:

```prisma
model PaidImageLog {
  id              String   @id @default(cuid())
  source          String   @default("worker") // worker | backfill
  backfillKey     String?  @unique // ProductImage.id na importacao historica (idempotencia)
  productReviewId String?
  productName     String?
  sku             String?
  slot            String
  projectId       String?
  projectName     String?
  userId          String?  // dono do projeto NO MOMENTO da geracao
  userEmail       String?
  teamId          String?
  teamName        String?
  keyEnvVar       String?  // env da chave OpenAI que pagou a chamada
  model           String
  quality         String
  costUsd         Float    // estimateImageUsd no momento da chamada
  tokensTotal     Int?
  tokensInput     Int?
  tokensOutput    Int?
  createdAt       DateTime @default(now())

  @@index([teamId, createdAt])
  @@index([userId, createdAt])
  @@index([createdAt])
}

// Pool de codigo de barra (EAN) comprado pela empresa, usado quando o produto
// nao tem GTIN de fabrica. Uma unica tabela serve de pool E de log: cada
// codigo muda de "available" pra "assigned" UMA vez, PERMANENTEMENTE (nunca
// reaproveitado, mesmo se o produto for apagado ou o GTIN for trocado depois
// por um valor real) - entao uma linha por codigo ja e o proprio registro do
// evento, sem precisar de uma tabela ledger separada. Sem FK nos campos
// assigned* (mesmo padrao de PaidImageLog/CreditConsumption): o log precisa
// sobreviver ao produto/projeto serem apagados.
model BarcodePoolCode {
  id            String   @id @default(cuid())
  code          String   @unique
  status        String   @default("available") // "available" | "assigned"
  importedAt    DateTime @default(now())
  importedBy    String

  assignedAt               DateTime?
  assignedProductReviewId  String?
  assignedProductSku       String?
  assignedProjectId        String?
  assignedProjectName      String?
  assignedByUserId         String?
  assignedByUserEmail      String?

  @@index([status])
  @@index([assignedProjectId, assignedAt])
}

model MercadoLivreCandidate {
```

- [ ] **Step 2: Gerar e aplicar a migration**

Run: `npx prisma migrate dev --name add_barcode_pool_code`
Expected: cria `prisma/migrations/<timestamp>_add_barcode_pool_code/migration.sql` com `CREATE TABLE "BarcodePoolCode" (...)` + índices, aplica no banco de dev, roda `prisma generate` automaticamente (client atualizado com `prisma.barcodePoolCode`).

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): model BarcodePoolCode pro pool de codigo de barra interno"
```

---

### Task 2: `lib/barcode-pool.ts` — normalização/validação das linhas importadas

**Files:**
- Create: `lib/barcode-pool.ts`
- Test: `tests/barcode-pool.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: `normalizeBarcodeLines(raw: string): { valid: string[]; invalid: string[] }` — usada pela Task 3 (rota de import). `valid` vem deduplicado, sem espaços/hífens, só dígitos 8–14 chars. `invalid` traz as linhas originais (não normalizadas) que falharam no formato.

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/barcode-pool.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { normalizeBarcodeLines } from "@/lib/barcode-pool";

describe("normalizeBarcodeLines", () => {
  it("aceita linhas so com digitos, 8 a 14 caracteres", () => {
    const result = normalizeBarcodeLines("78912345\n7891234567890");
    expect(result.valid).toEqual(["78912345", "7891234567890"]);
    expect(result.invalid).toEqual([]);
  });

  it("remove espacos e hifens antes de validar", () => {
    const result = normalizeBarcodeLines("789-1234-567890\n 789 1234 5678 ");
    expect(result.valid).toEqual(["7891234567890", "78912345678"]);
    expect(result.invalid).toEqual([]);
  });

  it("rejeita linha com letra ou tamanho fora do range 8-14, mantendo o texto original em invalid", () => {
    const result = normalizeBarcodeLines("ABC12345\n123\n123456789012345");
    expect(result.invalid).toEqual(["ABC12345", "123", "123456789012345"]);
    expect(result.valid).toEqual([]);
  });

  it("ignora linhas vazias e deduplica dentro da mesma importacao", () => {
    const result = normalizeBarcodeLines("7891234567890\n\n7891234567890\n   \n");
    expect(result.valid).toEqual(["7891234567890"]);
    expect(result.invalid).toEqual([]);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/barcode-pool.test.ts`
Expected: FAIL — `Cannot find module '@/lib/barcode-pool'` (arquivo ainda não existe).

- [ ] **Step 3: Implementar**

Crie `lib/barcode-pool.ts`:

```ts
const BARCODE_FORMAT = /^\d{8,14}$/;

export type NormalizeBarcodesResult = {
  valid: string[];
  invalid: string[];
};

// Normaliza uma lista colada (1 codigo por linha): remove espacos/hifens
// internos, descarta linha vazia, valida formato (so digitos, 8-14 chars) e
// deduplica dentro da MESMA importacao. Dedup contra codigos ja existentes no
// banco fica por conta de quem chama (precisa de acesso ao Prisma).
export function normalizeBarcodeLines(raw: string): NormalizeBarcodesResult {
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/[\s-]/g, "");
    if (BARCODE_FORMAT.test(cleaned)) {
      valid.add(cleaned);
    } else {
      invalid.push(line);
    }
  }
  return { valid: Array.from(valid), invalid };
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/barcode-pool.test.ts`
Expected: 4 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/barcode-pool.ts tests/barcode-pool.test.ts
git commit -m "feat(barcode): normalizeBarcodeLines pra validar lote de codigo colado"
```

---

### Task 3: `POST /api/admin/barcodes/import` — importar lote (admin)

**Files:**
- Create: `app/api/admin/barcodes/import/route.ts`
- Test: `tests/admin-barcodes-import-route.test.ts`

**Interfaces:**
- Consumes: `normalizeBarcodeLines` (Task 2).
- Produces: rota `POST /api/admin/barcodes/import`, body `{ codes: string }` (textarea, 1 código por linha), resposta `{ ok: true, imported: number, skipped: number, invalid: number }`. `imported` = novos inseridos com `status: "available"`; `skipped` = válidos mas já existentes no banco; `invalid` = fora do formato. Usada pela Task 6 (`BarcodePoolPanel`).

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/admin-barcodes-import-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));

const { barcodeFindMany, barcodeCreateMany } = vi.hoisted(() => ({
  barcodeFindMany: vi.fn(),
  barcodeCreateMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    barcodePoolCode: { findMany: barcodeFindMany, createMany: barcodeCreateMany }
  }
}));

import { POST } from "@/app/api/admin/barcodes/import/route";
import { getSessionUser } from "@/lib/session";

const adminUser = { id: "admin-1", email: "admin@truthcommerce.com.br", role: "admin" };
const operatorUser = { id: "user-1", email: "user@truthcommerce.com.br", role: "operador" };

function request(codes: string) {
  return new Request("http://localhost/api/admin/barcodes/import", {
    method: "POST",
    body: JSON.stringify({ codes })
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  barcodeFindMany.mockReset();
  barcodeCreateMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(adminUser as never);
  barcodeFindMany.mockResolvedValue([]);
  barcodeCreateMany.mockResolvedValue({ count: 0 });
});

describe("POST /api/admin/barcodes/import", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request("78912345"));
    expect(response.status).toBe(401);
  });

  it("usuario nao-admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(operatorUser as never);
    const response = await POST(request("78912345"));
    expect(response.status).toBe(403);
    expect(barcodeCreateMany).not.toHaveBeenCalled();
  });

  it("importa codigos validos e novos, conta invalidos", async () => {
    barcodeFindMany.mockResolvedValue([]);

    const response = await POST(request("78912345\nABC\n7891234567890"));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, imported: 2, skipped: 0, invalid: 1 });
    expect(barcodeCreateMany).toHaveBeenCalledWith({
      data: [
        { code: "78912345", importedBy: "admin@truthcommerce.com.br" },
        { code: "7891234567890", importedBy: "admin@truthcommerce.com.br" }
      ]
    });
  });

  it("codigo que ja existe no banco -> conta como skipped, nao duplica", async () => {
    barcodeFindMany.mockResolvedValue([{ code: "78912345" }]);

    const response = await POST(request("78912345\n7891234567890"));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, imported: 1, skipped: 1, invalid: 0 });
    expect(barcodeCreateMany).toHaveBeenCalledWith({
      data: [{ code: "7891234567890", importedBy: "admin@truthcommerce.com.br" }]
    });
  });

  it("nenhum codigo valido -> nao chama createMany", async () => {
    const response = await POST(request("ABC\n123"));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, imported: 0, skipped: 0, invalid: 2 });
    expect(barcodeCreateMany).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/admin-barcodes-import-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/admin/barcodes/import/route'` (rota ainda não existe).

- [ ] **Step 3: Implementar a rota**

Crie `app/api/admin/barcodes/import/route.ts`:

```ts
import { NextResponse } from "next/server";
import { normalizeBarcodeLines } from "@/lib/barcode-pool";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

// Importa um lote de codigo de barra (colado, 1 por linha) pro pool interno.
// Admin-only: mexe num recurso finito e comprado pela empresa.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const raw = String(body.codes ?? "");
  const { valid, invalid } = normalizeBarcodeLines(raw);

  if (!valid.length) {
    return NextResponse.json({ ok: true, imported: 0, skipped: 0, invalid: invalid.length });
  }

  const existing = await prisma.barcodePoolCode.findMany({
    where: { code: { in: valid } },
    select: { code: true }
  });
  const existingCodes = new Set(existing.map((row) => row.code));
  const toInsert = valid.filter((code) => !existingCodes.has(code));

  if (toInsert.length) {
    await prisma.barcodePoolCode.createMany({
      data: toInsert.map((code) => ({ code, importedBy: user.email }))
    });
  }

  return NextResponse.json({
    ok: true,
    imported: toInsert.length,
    skipped: valid.length - toInsert.length,
    invalid: invalid.length
  });
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/admin-barcodes-import-route.test.ts`
Expected: 5 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/admin/barcodes/import/route.ts tests/admin-barcodes-import-route.test.ts
git commit -m "feat(barcode): rota admin de importacao de lote de codigo de barra"
```

---

### Task 4: `POST /api/products/[id]/barcode/assign` — atribuir código a um produto

**Files:**
- Create: `app/api/products/[id]/barcode/assign/route.ts`
- Test: `tests/product-barcode-assign-route.test.ts`

**Interfaces:**
- Consumes: nada novo (usa `getSessionUser`, `ensureProjectAccess`, `prisma` diretamente).
- Produces: rota `POST /api/products/[id]/barcode/assign`, sem body. Sucesso: `{ ok: true, code: string }` (200) e grava `code` em `ProductReview.gtin`. Sem código disponível: `{ ok: false, error }` (409). Produto já tem GTIN: `{ ok: false, error }` (400). Usada pela Task 5 (botão no `ProductSheetDataPanel`).

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/product-barcode-assign-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  projectFindUnique,
  barcodeFindFirst,
  barcodeUpdateMany,
  productReviewUpdate,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  barcodeFindFirst: vi.fn(),
  barcodeUpdateMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, update: productReviewUpdate },
    project: { findUnique: projectFindUnique },
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/barcode/assign/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto X" };
const productSemGtin = { id: "review-1", projectId: "project-1", sku: "SKU-1", gtin: null };

function request() {
  return new Request("http://localhost/api/products/review-1/barcode/assign", { method: "POST" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  projectFindUnique.mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdateMany.mockReset();
  productReviewUpdate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    productReview: { update: productReviewUpdate }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  productReviewFindUnique.mockResolvedValue(productSemGtin);
});

describe("POST /api/products/[id]/barcode/assign", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(401);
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

  it("produto ja tem gtin -> 400, nao mexe no pool", async () => {
    productReviewFindUnique.mockResolvedValue({ ...productSemGtin, gtin: "7891234500000" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(400);
    expect(barcodeFindFirst).not.toHaveBeenCalled();
  });

  it("pool vazio -> 409", async () => {
    barcodeFindFirst.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();
    expect(response.status).toBe(409);
    expect(payload.ok).toBe(false);
  });

  it("atribui o codigo disponivel mais antigo e grava no produto", async () => {
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, code: "7891234567890" });
    expect(barcodeFindFirst).toHaveBeenCalledWith({
      where: { status: "available" },
      orderBy: { importedAt: "asc" }
    });
    expect(barcodeUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-1", status: "available" },
      data: expect.objectContaining({
        status: "assigned",
        assignedProductReviewId: "review-1",
        assignedProductSku: "SKU-1",
        assignedProjectId: "project-1",
        assignedProjectName: "Projeto X",
        assignedByUserId: "user-1",
        assignedByUserEmail: "user@example.com"
      })
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: "7891234567890" }
    });
  });

  it("corrida: primeiro codigo ja foi pego por outro operador -> tenta o proximo", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234567890" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234567891" });
    barcodeUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, code: "7891234567891" });
    expect(barcodeFindFirst).toHaveBeenCalledTimes(2);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: "7891234567891" }
    });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/product-barcode-assign-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/products/[id]/barcode/assign/route'` (rota ainda não existe).

- [ ] **Step 3: Implementar a rota**

Crie `app/api/products/[id]/barcode/assign/route.ts`:

```ts
import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Atribui manualmente o proximo codigo de barra disponivel do pool interno a
// um produto sem GTIN. Permanente: o codigo NUNCA volta pro pool, mesmo que o
// GTIN do produto seja trocado depois por um valor real do fornecedor.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });

  let project: { id: string; name: string; ownerId: string } | null = null;
  if (product.projectId) {
    project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  if (product.gtin) {
    return NextResponse.json({ ok: false, error: "Produto ja tem GTIN preenchido." }, { status: 400 });
  }

  const code = await prisma.$transaction(async (database) => {
    // Compare-and-swap: findFirst + updateMany condicional no status. Se dois
    // operadores clicarem ao mesmo tempo, o updateMany do segundo casa 0 linhas
    // (o Postgres re-avalia o WHERE apos esperar o lock do primeiro) e o loop
    // tenta o proximo codigo disponivel - nunca os dois saem com o mesmo codigo.
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await database.barcodePoolCode.findFirst({
        where: { status: "available" },
        orderBy: { importedAt: "asc" }
      });
      if (!next) return null;

      const result = await database.barcodePoolCode.updateMany({
        where: { id: next.id, status: "available" },
        data: {
          status: "assigned",
          assignedAt: new Date(),
          assignedProductReviewId: product.id,
          assignedProductSku: product.sku,
          assignedProjectId: product.projectId,
          assignedProjectName: project?.name ?? null,
          assignedByUserId: user.id,
          assignedByUserEmail: user.email
        }
      });
      if (result.count === 1) {
        await database.productReview.update({ where: { id: product.id }, data: { gtin: next.code } });
        return next.code as string;
      }
    }
    return null;
  });

  if (!code) {
    return NextResponse.json({ ok: false, error: "Sem codigos disponiveis no banco. Avise o admin." }, { status: 409 });
  }

  return NextResponse.json({ ok: true, code });
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/product-barcode-assign-route.test.ts`
Expected: 7 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/products/[id]/barcode/assign/route.ts tests/product-barcode-assign-route.test.ts
git commit -m "feat(barcode): rota de atribuicao manual de codigo interno a um produto"
```

---

### Task 5: Botão "Atribuir código interno" em `ProductSheetDataPanel.tsx`

**Files:**
- Modify: `components/ProductSheetDataPanel.tsx`

**Interfaces:**
- Consumes: `POST /api/products/[id]/barcode/assign` (Task 4).
- Produces: nenhuma interface nova — só UI.

- [ ] **Step 1: Importar os ícones novos**

Troque:

```tsx
import { ExternalLink, Link as LinkIcon, Loader2, Pencil, ShoppingBag, X } from "lucide-react";
```

por:

```tsx
import { ExternalLink, Link as LinkIcon, Loader2, Pencil, ScanBarcode, ShoppingBag, X } from "lucide-react";
```

- [ ] **Step 2: Adicionar estado e função de atribuição**

Troque:

```tsx
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
```

por:

```tsx
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assigningBarcode, setAssigningBarcode] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
```

Logo depois da função `save()` (antes de `if (editing) {`), adicione:

```tsx
  async function assignBarcode() {
    setAssigningBarcode(true);
    setBarcodeError(null);
    try {
      const response = await fetch(`/api/products/${product.id}/barcode/assign`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atribuir codigo.");
      router.refresh();
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : "Falha ao atribuir codigo.");
    } finally {
      setAssigningBarcode(false);
    }
  }
```

- [ ] **Step 3: Renderizar o botão no modo leitura, quando falta GTIN**

Troque (fechamento do `<dl>` de leitura, seguido da seção de descrição):

```tsx
      <dl className="grid gap-3 text-sm">
        {fields.map(([label, value, mono]) => (
          <div key={String(label)} className="grid grid-cols-[130px_1fr] gap-3">
            <dt style={{ color: "var(--muted)" }}>{label}</dt>
            <dd className="font-medium" style={{ color: "var(--ink)" }}>{mono ? <code className="font-mono">{value ? String(value) : "-"}</code> : value ? String(value) : "-"}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
```

por:

```tsx
      <dl className="grid gap-3 text-sm">
        {fields.map(([label, value, mono]) => (
          <div key={String(label)} className="grid grid-cols-[130px_1fr] gap-3">
            <dt style={{ color: "var(--muted)" }}>{label}</dt>
            <dd className="font-medium" style={{ color: "var(--ink)" }}>{mono ? <code className="font-mono">{value ? String(value) : "-"}</code> : value ? String(value) : "-"}</dd>
          </div>
        ))}
      </dl>
      {!product.gtin && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-card px-3 py-2" style={{ background: "var(--bg)" }}>
          <span className="text-sm" style={{ color: "var(--muted)" }}>Sem GTIN.</span>
          <Button variant="secondary" className="h-7 px-3 text-xs" onClick={assignBarcode} disabled={assigningBarcode}>
            {assigningBarcode ? <Loader2 size={13} className="animate-spin" /> : <ScanBarcode size={13} />}
            {assigningBarcode ? "Atribuindo..." : "Atribuir código interno"}
          </Button>
        </div>
      )}
      {barcodeError && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{barcodeError}</p>}
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Checagem manual**

Releia o componente e confirme: o botão só aparece no modo leitura quando `product.gtin` é vazio; some assim que `router.refresh()` recarrega o produto com o `gtin` preenchido. Se `npm run dev` estiver disponível nesta sessão, abra `/products/[id]` de um produto sem GTIN, clique "Atribuir código interno" e confirme que o campo GTIN passa a mostrar o código; se o pool estiver vazio nesse ambiente, confirme que a mensagem de erro aparece em vez de travar.

- [ ] **Step 6: Commit**

```bash
git add components/ProductSheetDataPanel.tsx
git commit -m "feat(products): botao para atribuir codigo de barra interno quando falta GTIN"
```

---

### Task 6: Painel admin `BarcodePoolPanel` + wiring em `/settings`

**Files:**
- Create: `components/BarcodePoolPanel.tsx`
- Modify: `app/settings/page.tsx`

**Interfaces:**
- Consumes: `POST /api/admin/barcodes/import` (Task 3); `prisma.barcodePoolCode` (Task 1), consultado direto em `app/settings/page.tsx` (Server Component, mesmo padrão de `users`/`teamRows`/`auditLogs` já existentes ali).
- Produces: componente `BarcodePoolPanel({ availableCount: number; assignedRows: BarcodeAssignedRow[] })`, exportando também o tipo `BarcodeAssignedRow`.

- [ ] **Step 1: Criar o componente**

Crie `components/BarcodePoolPanel.tsx`:

```tsx
"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, ScanBarcode } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Textarea } from "@/components/ui";
import { shortDate } from "@/lib/utils";

const LOW_STOCK_THRESHOLD = 50;

export type BarcodeAssignedRow = {
  id: string;
  code: string;
  projectId: string | null;
  projectName: string | null;
  productSku: string | null;
  userEmail: string | null;
  assignedAt: string;
};

type ProjectGroup = {
  projectId: string | null;
  projectName: string;
  rows: BarcodeAssignedRow[];
};

function groupByProject(rows: BarcodeAssignedRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const row of rows) {
    const key = row.projectId ?? "sem-projeto";
    if (!map.has(key)) {
      map.set(key, { projectId: row.projectId, projectName: row.projectName || "(sem projeto)", rows: [] });
    }
    map.get(key)!.rows.push(row);
  }
  return Array.from(map.values()).sort((a, b) => b.rows.length - a.rows.length);
}

export function BarcodePoolPanel({
  availableCount,
  assignedRows
}: {
  availableCount: number;
  assignedRows: BarcodeAssignedRow[];
}) {
  const router = useRouter();
  const [codes, setCodes] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ imported: number; skipped: number; invalid: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  async function importCodes() {
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/admin/barcodes/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ codes })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      setResult({ imported: data.imported, skipped: data.skipped, invalid: data.invalid });
      setCodes("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao importar.");
    } finally {
      setImporting(false);
    }
  }

  const groups = groupByProject(assignedRows);

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ScanBarcode size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Códigos de barra internos</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Pool de EAN comprados pela empresa, usado quando o produto não tem GTIN de fábrica.
      </p>

      <p
        className="mb-4 text-sm font-semibold"
        style={{ color: availableCount < LOW_STOCK_THRESHOLD ? "var(--warn)" : "var(--ink)" }}
      >
        {availableCount} disponíveis / {assignedRows.length} atribuídos
        {availableCount < LOW_STOCK_THRESHOLD ? " — estoque baixo, considere comprar mais" : ""}
      </p>

      <div className="mb-5">
        <Textarea
          className="min-h-28"
          placeholder="Um código por linha"
          value={codes}
          onChange={(e) => setCodes(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button onClick={importCodes} disabled={importing || !codes.trim()}>
            {importing ? <Loader2 size={16} className="animate-spin" /> : null}
            {importing ? "Importando..." : "Importar códigos"}
          </Button>
          {result && (
            <span className="text-sm" style={{ color: "var(--muted)" }}>
              {result.imported} importados, {result.skipped} já existiam, {result.invalid} inválidos
            </span>
          )}
        </div>
        {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      </div>

      {groups.length === 0 ? (
        <p className="rounded-card px-3 py-6 text-center text-sm" style={{ background: "var(--bg)", color: "var(--muted)" }}>
          Nenhum código atribuído ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-card border" style={{ borderColor: "var(--line)" }}>
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--muted)" }}>
              <tr>
                <th className="px-3 py-2">Projeto</th>
                <th className="px-3 py-2">Códigos usados</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
              {groups.map((group) => {
                const key = group.projectId ?? "sem-projeto";
                const expanded = expandedKey === key;
                return (
                  <Fragment key={key}>
                    <tr
                      className="cursor-pointer border-t"
                      style={{ borderColor: "var(--line)" }}
                      onClick={() => setExpandedKey(expanded ? null : key)}
                    >
                      <td className="px-3 py-2" style={{ color: "var(--ink)" }}>
                        <span className="inline-flex items-center gap-1">
                          <ChevronDown size={14} className={expanded ? "rotate-180 transition-transform" : "transition-transform"} />
                          {group.projectName}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold" style={{ color: "var(--ink)" }}>{group.rows.length}</td>
                    </tr>
                    {expanded && group.rows.map((row) => (
                      <tr key={row.id} style={{ background: "var(--bg)" }}>
                        <td className="px-3 py-2 pl-9 text-xs" style={{ color: "var(--muted)" }} colSpan={2}>
                          <code className="font-mono">{row.code}</code> · SKU {row.productSku || "-"} · {row.userEmail || "-"} · {shortDate(row.assignedAt)}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
```

- [ ] **Step 2: Buscar os dados em `app/settings/page.tsx` e renderizar o painel**

Troque:

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { AuditLogPanel } from "@/components/AuditLogPanel";
import { IntegrationsPanel } from "@/components/IntegrationsPanel";
import { Kicker } from "@/components/hud";
import { ResetProductsButton } from "@/components/settings/ResetProductsButton";
import { TeamsPanel } from "@/components/TeamsPanel";
import { Card, LinkButton } from "@/components/ui";
import { UsersPanel } from "@/components/UsersPanel";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
```

por:

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { AuditLogPanel } from "@/components/AuditLogPanel";
import { BarcodePoolPanel } from "@/components/BarcodePoolPanel";
import { IntegrationsPanel } from "@/components/IntegrationsPanel";
import { Kicker } from "@/components/hud";
import { ResetProductsButton } from "@/components/settings/ResetProductsButton";
import { TeamsPanel } from "@/components/TeamsPanel";
import { Card, LinkButton } from "@/components/ui";
import { UsersPanel } from "@/components/UsersPanel";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
```

Troque:

```tsx
  const teams = teamRows.map((t) => ({
    id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, active: t.active,
    keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim()), members: t._count.members,
  }));

  return (
```

por:

```tsx
  const teams = teamRows.map((t) => ({
    id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, active: t.active,
    keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim()), members: t._count.members,
  }));
  const barcodeAvailableCount = isAdmin(user)
    ? await prisma.barcodePoolCode.count({ where: { status: "available" } })
    : 0;
  const barcodeAssignedRows = isAdmin(user)
    ? await prisma.barcodePoolCode.findMany({
        where: { status: "assigned" },
        orderBy: { assignedAt: "desc" },
        select: {
          id: true,
          code: true,
          assignedProjectId: true,
          assignedProjectName: true,
          assignedProductSku: true,
          assignedByUserEmail: true,
          assignedAt: true
        }
      })
    : [];

  return (
```

Troque:

```tsx
        {isAdmin(user) && (
          <AuditLogPanel
            rows={auditLogs.map((row) => ({
              id: row.id,
              action: row.action,
              actorEmail: row.actorEmail,
              targetType: row.targetType,
              targetName: row.targetName,
              detail: row.detail,
              createdAt: row.createdAt.toISOString()
            }))}
          />
        )}
        {isAdmin(user) && (
          <Card className="p-5">
            <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Uso do Codex</h2>
```

por:

```tsx
        {isAdmin(user) && (
          <AuditLogPanel
            rows={auditLogs.map((row) => ({
              id: row.id,
              action: row.action,
              actorEmail: row.actorEmail,
              targetType: row.targetType,
              targetName: row.targetName,
              detail: row.detail,
              createdAt: row.createdAt.toISOString()
            }))}
          />
        )}
        {isAdmin(user) && (
          <BarcodePoolPanel
            availableCount={barcodeAvailableCount}
            assignedRows={barcodeAssignedRows.map((row) => ({
              id: row.id,
              code: row.code,
              projectId: row.assignedProjectId,
              projectName: row.assignedProjectName,
              productSku: row.assignedProductSku,
              userEmail: row.assignedByUserEmail,
              assignedAt: row.assignedAt ? row.assignedAt.toISOString() : ""
            }))}
          />
        )}
        {isAdmin(user) && (
          <Card className="p-5">
            <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Uso do Codex</h2>
```

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Checagem manual**

Releia os dois arquivos e confirme: `BarcodePoolPanel` só aparece pra admin (mesmo padrão dos outros painéis da página); o contador fica em `--warn` quando `availableCount < 50`; a tabela por projeto ordena do maior consumo pro menor; clicar numa linha de projeto expande as linhas individuais de código, clicar de novo recolhe. Se `npm run dev` estiver disponível nesta sessão, abra `/settings` logado como admin, cole 2-3 códigos de teste no textarea, clique "Importar códigos" e confirme que o contador de disponíveis sobe.

- [ ] **Step 5: Commit**

```bash
git add components/BarcodePoolPanel.tsx app/settings/page.tsx
git commit -m "feat(settings): painel admin de importacao e consumo do pool de codigo de barra"
```

---

### Task 7: Entrada em "Novidades" (`lib/patch-notes.ts`)

**Files:**
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: nada novo — só conteúdo.

- [ ] **Step 1: Adicionar a entrada no topo do array**

Em `lib/patch-notes.ts`, logo depois de `export const PATCH_NOTES: PatchNote[] = [`, adicione uma entrada nova ANTES da entrada mais recente que já existe hoje ali. Se este task rodar em outro dia, troque `"2026-08-13"` pela data real da implementação (formato `YYYY-MM-DD`, data do commit — convenção já documentada no topo do arquivo e no `CLAUDE.md`):

```ts
export const PATCH_NOTES: PatchNote[] = [
  {
    date: "2026-08-13",
    title: "Código de barras interno pra produto sem GTIN",
    description:
      "Produto sem código de barras do fornecedor agora pode receber um código interno da empresa direto na tela do produto (botão \"Atribuir código interno\", aparece quando o GTIN está vazio) — resolve a exigência de código de barras na exportação pro Bling sem precisar esperar o fornecedor mandar o GTIN oficial."
  },
  // ... entradas existentes continuam abaixo, sem alteração
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs: novidade do codigo de barras interno no painel de novidades"
```

---

### Task 8: Verificação final

**Files:** nenhum arquivo novo — task de verificação.

- [ ] **Step 1: Rodar a suíte de testes completa**

Run: `npx vitest run`
Expected: todos os testes passam — nenhuma regressão em nenhum arquivo tocado por este plano nem em nenhum outro.

- [ ] **Step 2: Checar tipos do projeto inteiro**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Revisão manual — checklist do spec**

Confirme lendo o diff acumulado que:
- `BarcodePoolCode` é a única tabela nova, sem FK nos campos `assigned*`, com `code` `@unique`.
- Atribuição é manual (botão em `ProductSheetDataPanel`), nunca automática no export.
- Qualquer operador com acesso ao projeto consegue atribuir (a rota não checa `isAdmin`).
- Importação de lote é admin-only.
- Código atribuído nunca volta pro pool (não existe nenhuma rota/lógica de "liberar"/"devolver").
- Produto que já tem GTIN não consegue disparar nova atribuição (guard de 400 na rota).
- Duas atribuições concorrentes pro mesmo produto nunca saem com o mesmo código (teste de corrida da Task 4 cobre isso).
- Painel admin mostra contador de disponíveis com destaque quando `< 50`, e tabela por projeto expansível com o detalhe de cada código.
- Entrada nova em `PATCH_NOTES` com a data correta.

Nenhum commit adicional necessário — é a checagem final antes do merge (a cargo de `finishing-a-development-branch`).
