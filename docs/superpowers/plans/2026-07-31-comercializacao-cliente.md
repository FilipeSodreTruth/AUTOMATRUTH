# Comercialização por contas CLIENTE — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Contas CLIENTE com pacote de cadastros + prazo, consumo na aprovação final (copy + 4 fotos), reserva na importação, grace de 15 dias, telas de admin e relatório de uso/custo/receita.

**Architecture:** `ClientAccount` + ledgers append-only (`CreditGrant`, `CreditConsumption`); saldo/validade/estado sempre **derivados** por `lib/client-credits.ts` (pura). Enforcement em 3 camadas: reserva no import, consumo idempotente nos 2 endpoints de aprovação (reusando `finalizeProduct` de `lib/product-report.ts`), gates de estado/role nas rotas. Worker pago gera os 4 slots para projetos de cliente.

**Tech Stack:** Next.js 15 App Router, Prisma 5 + Postgres (Supabase), Vitest, Tailwind + componentes `components/hud`.

**Spec:** `docs/superpowers/specs/2026-07-31-comercializacao-cliente-design.md` (leia antes de qualquer task).

## Global Constraints

- Worktree: `.claude/worktrees/comercializacao-cliente`, branch `feat/comercializacao-cliente` (base `origin/main` 67c191d).
- Commits: Conventional Commits **sem acentos** (`feat(clientes): ...`). UI e mensagens de erro em pt-BR **com** acentos.
- TDD: teste falhando antes da implementação, em `tests/*.test.ts`, padrão `vi.hoisted` + `vi.mock("@/lib/prisma", ...)` (copie de `tests/image-claim.test.ts`).
- Migrations **aditivas**, pasta `prisma/migrations/AAAAMMDDHHMMSS_nome/migration.sql` escrita à mão (o deploy roda `prisma migrate deploy` no start do container).
- Portões de merge: `npm test` verde + `npx tsc --noEmit` limpo + `npm run build` limpo.
- Visual: nunca `text-white`/`text-black`/cor literal em .tsx — use tokens (`var(--ink)`, `var(--muted)`, `<Chip tone>`); raios semânticos `rounded-card`/`rounded-control`; "mono é dado, não rótulo". As provas `docs/rocks/proofs/rock4.mts`..`rock6.mts` policiam isso.
- Grace period: **15 dias** (constante `GRACE_DAYS` — definida UMA vez em `lib/client-credits.ts`).
- Estados de conta: `"ativa" | "grace" | "bloqueada"` (strings exatas, minúsculas).
- Role nova: `"cliente"` (User.role é string livre; hoje `admin | operador`).

---

### Task 1: Schema Prisma + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260731120000_client_accounts/migration.sql`

**Interfaces:**
- Produces: models `ClientAccount`, `CreditGrant`, `CreditConsumption`; `User.clientAccountId String?` + relação `clientAccount`.

- [ ] **Step 1: Adicionar os models ao `prisma/schema.prisma`**

No model `User`, troque o comentário da role e adicione o vínculo:

```prisma
  role          String        @default("operador") // admin | operador | cliente
  clientAccountId String?
  clientAccount   ClientAccount? @relation(fields: [clientAccountId], references: [id], onDelete: SetNull)
```

Depois do model `Team`, adicione:

```prisma
// Conta comercial de CLIENTE (empresa). Varios logins (User.role "cliente")
// dividem o MESMO pacote de cadastros. Saldo, validade e estado NUNCA sao
// armazenados - sao derivados dos ledgers (lib/client-credits.ts).
model ClientAccount {
  id          String        @id @default(cuid())
  name        String
  notes       String?
  suspendedAt DateTime?     // bloqueio manual do admin (independe de saldo/prazo)
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt
  users       User[]
  grants      CreditGrant[]
}

// Ledger APPEND-ONLY de vendas/renovacoes de pacote. Renovar = inserir linha.
model CreditGrant {
  id              String        @id @default(cuid())
  clientAccountId String
  credits         Int           // qtd de cadastros vendidos
  accessDays      Int           // prazo de acesso a partir DESTE grant
  amountBrl       Float?        // valor cobrado (relatorio de receita/margem)
  grantedByEmail  String
  note            String?
  createdAt       DateTime      @default(now())
  clientAccount   ClientAccount @relation(fields: [clientAccountId], references: [id], onDelete: Cascade)

  @@index([clientAccountId, createdAt])
}

// Ledger APPEND-ONLY de consumo: 1 linha por produto FINALIZADO (copy aprovada
// + 4 fotos). SEM FK de produto/projeto (como PaidImageLog): a contabilidade
// sobrevive se produto/projeto/usuario forem apagados. productReviewId @unique
// = idempotencia (reaprovar nao debita 2x).
model CreditConsumption {
  id              String   @id @default(cuid())
  clientAccountId String
  productReviewId String   @unique
  productName     String?
  projectId       String?
  projectName     String?
  userEmail       String?  // quem completou a aprovacao
  createdAt       DateTime @default(now())

  @@index([clientAccountId, createdAt])
}
```

- [ ] **Step 2: Escrever a migration à mão**

`prisma/migrations/20260731120000_client_accounts/migration.sql`:

```sql
CREATE TABLE "ClientAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClientAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreditGrant" (
    "id" TEXT NOT NULL,
    "clientAccountId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "accessDays" INTEGER NOT NULL,
    "amountBrl" DOUBLE PRECISION,
    "grantedByEmail" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditGrant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CreditGrant_clientAccountId_fkey" FOREIGN KEY ("clientAccountId")
      REFERENCES "ClientAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CreditGrant_clientAccountId_createdAt_idx"
  ON "CreditGrant"("clientAccountId", "createdAt");

CREATE TABLE "CreditConsumption" (
    "id" TEXT NOT NULL,
    "clientAccountId" TEXT NOT NULL,
    "productReviewId" TEXT NOT NULL,
    "productName" TEXT,
    "projectId" TEXT,
    "projectName" TEXT,
    "userEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditConsumption_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreditConsumption_productReviewId_key"
  ON "CreditConsumption"("productReviewId");
CREATE INDEX "CreditConsumption_clientAccountId_createdAt_idx"
  ON "CreditConsumption"("clientAccountId", "createdAt");

ALTER TABLE "User" ADD COLUMN "clientAccountId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_clientAccountId_fkey"
  FOREIGN KEY ("clientAccountId") REFERENCES "ClientAccount"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 3: Gerar client e conferir**

Run: `npm run prisma:generate && npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 4: Commit**

```bash
git add prisma/
git commit -m "feat(clientes): schema de contas cliente com ledgers de creditos"
```

---

### Task 2: `lib/client-credits.ts` — estado derivado (lib pura) + `isCliente`

**Files:**
- Create: `lib/client-credits.ts`
- Modify: `lib/session.ts` (adicionar `clientAccountId` ao `SessionUser` + `isCliente`)
- Test: `tests/client-credits.test.ts`

**Interfaces:**
- Produces:
  - `GRACE_DAYS = 15`
  - `type GrantLite = { credits: number; accessDays: number; createdAt: Date }`
  - `type AccountState = "ativa" | "grace" | "bloqueada"`
  - `type AccountStatus = { state: AccountState; totalCredits: number; consumed: number; balance: number; validUntil: Date | null; limitReachedAt: Date | null; graceUntil: Date | null }`
  - `computeAccountStatus(input: { grants: GrantLite[]; consumed: number; lastConsumptionAt: Date | null; suspendedAt: Date | null; now?: Date }): AccountStatus`
  - `isCliente(user: SessionUser | null): boolean` (em `lib/session.ts`); `SessionUser.clientAccountId: string | null`

- [ ] **Step 1: Escrever os testes que falham** (`tests/client-credits.test.ts`)

```ts
import { describe, it, expect } from "vitest";
import { computeAccountStatus, GRACE_DAYS } from "@/lib/client-credits";

const DAY = 24 * 60 * 60 * 1000;
const base = new Date("2026-07-01T12:00:00Z");
const grant = (credits: number, accessDays: number, createdAt = base) => ({ credits, accessDays, createdAt });

describe("computeAccountStatus", () => {
  it("sem grants: bloqueada", () => {
    const s = computeAccountStatus({ grants: [], consumed: 0, lastConsumptionAt: null, suspendedAt: null, now: base });
    expect(s.state).toBe("bloqueada");
    expect(s.validUntil).toBeNull();
  });

  it("com saldo e dentro do prazo: ativa", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: new Date(base.getTime() + DAY), suspendedAt: null, now: new Date(base.getTime() + 5 * DAY) });
    expect(s.state).toBe("ativa");
    expect(s.balance).toBe(90);
    expect(s.validUntil).toEqual(new Date(base.getTime() + 30 * DAY));
  });

  it("prazo vencido ha 1 dia: grace ate vencimento + GRACE_DAYS", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: new Date(base.getTime() + DAY), suspendedAt: null, now: new Date(base.getTime() + 31 * DAY) });
    expect(s.state).toBe("grace");
    expect(s.graceUntil).toEqual(new Date(base.getTime() + (30 + GRACE_DAYS) * DAY));
  });

  it("prazo vencido ha mais de GRACE_DAYS: bloqueada", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: null, suspendedAt: null, now: new Date(base.getTime() + (30 + GRACE_DAYS + 1) * DAY) });
    expect(s.state).toBe("bloqueada");
  });

  it("saldo zerado dentro do prazo: grace a partir do consumo que zerou", () => {
    const zerou = new Date(base.getTime() + 10 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 100, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(base.getTime() + 12 * DAY) });
    expect(s.state).toBe("grace");
    expect(s.balance).toBe(0);
    expect(s.limitReachedAt).toEqual(zerou);
    expect(s.graceUntil).toEqual(new Date(zerou.getTime() + GRACE_DAYS * DAY));
  });

  it("renovacao durante o grace reativa: saldo soma e prazo conta do novo grant", () => {
    const renova = new Date(base.getTime() + 35 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30), grant(100, 30, renova)], consumed: 100, lastConsumptionAt: new Date(base.getTime() + 20 * DAY), suspendedAt: null, now: new Date(renova.getTime() + DAY) });
    expect(s.state).toBe("ativa");
    expect(s.totalCredits).toBe(200);
    expect(s.balance).toBe(100);
    expect(s.validUntil).toEqual(new Date(renova.getTime() + 30 * DAY));
  });

  it("consumo alem do contratado (overshoot): balance nunca negativo, estado grace", () => {
    const zerou = new Date(base.getTime() + 10 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 103, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(zerou.getTime() + DAY) });
    expect(s.balance).toBe(0);
    expect(s.state).toBe("grace");
  });

  it("suspendedAt: bloqueada mesmo com saldo e prazo", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 0, lastConsumptionAt: null, suspendedAt: base, now: new Date(base.getTime() + DAY) });
    expect(s.state).toBe("bloqueada");
  });

  it("prazo vence antes do saldo zerar: limitReachedAt = vencimento (o mais cedo)", () => {
    const zerou = new Date(base.getTime() + 40 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 100, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(base.getTime() + 41 * DAY) });
    expect(s.limitReachedAt).toEqual(new Date(base.getTime() + 30 * DAY));
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/client-credits.test.ts`
Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implementar `lib/client-credits.ts`**

```ts
// Estado comercial de uma conta CLIENTE, DERIVADO dos ledgers - nada e
// armazenado, entao nenhum job precisa "desativar" conta: no dia seguinte ao
// limite ela ja calcula "grace"/"bloqueada" sozinha. Funcao PURA (sem Prisma)
// para pagina, rotas e testes usarem a MESMA regra.

export const GRACE_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;

export type GrantLite = { credits: number; accessDays: number; createdAt: Date };
export type AccountState = "ativa" | "grace" | "bloqueada";

export type AccountStatus = {
  state: AccountState;
  totalCredits: number;
  consumed: number;
  balance: number;            // clampado em 0 (overshoot nao fica negativo na UI)
  validUntil: Date | null;    // ultimo grant + accessDays; null = nunca teve grant
  limitReachedAt: Date | null; // o que acabou PRIMEIRO (prazo ou saldo)
  graceUntil: Date | null;
};

export function computeAccountStatus(input: {
  grants: GrantLite[];
  consumed: number;
  lastConsumptionAt: Date | null;
  suspendedAt: Date | null;
  now?: Date;
}): AccountStatus {
  const now = input.now ?? new Date();
  const totalCredits = input.grants.reduce((sum, g) => sum + g.credits, 0);
  const balance = Math.max(0, totalCredits - input.consumed);

  const lastGrant = input.grants.reduce<GrantLite | null>(
    (best, g) => (!best || g.createdAt > best.createdAt ? g : best),
    null
  );
  const validUntil = lastGrant
    ? new Date(lastGrant.createdAt.getTime() + lastGrant.accessDays * DAY_MS)
    : null;

  // Limite = o que acabou primeiro. Prazo: so conta se JA venceu. Saldo: a data
  // do consumo que zerou (fallback: o proprio grant, p/ pacote de 0 creditos).
  const deadlineHit = validUntil && validUntil.getTime() <= now.getTime() ? validUntil : null;
  const balanceHit =
    totalCredits - input.consumed <= 0
      ? (input.lastConsumptionAt ?? lastGrant?.createdAt ?? null)
      : null;
  const hits = [deadlineHit, balanceHit].filter((d): d is Date => d !== null);
  const limitReachedAt = hits.length ? new Date(Math.min(...hits.map((d) => d.getTime()))) : null;
  const graceUntil = limitReachedAt ? new Date(limitReachedAt.getTime() + GRACE_DAYS * DAY_MS) : null;

  let state: AccountState;
  if (input.suspendedAt || !lastGrant) state = "bloqueada";
  else if (!limitReachedAt) state = "ativa";
  else if (graceUntil && now.getTime() <= graceUntil.getTime()) state = "grace";
  else state = "bloqueada";

  return { state, totalCredits, consumed: input.consumed, balance, validUntil, limitReachedAt, graceUntil };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/client-credits.test.ts`
Expected: PASS.

- [ ] **Step 5: `lib/session.ts` — `clientAccountId` + `isCliente`**

Em `SessionUser`, adicione `clientAccountId: string | null;`. No `select` de `getSessionUser`, adicione `clientAccountId: true`. Depois de `isAdmin`, adicione:

```ts
export function isCliente(user: SessionUser | null) {
  return user?.role === "cliente";
}
```

- [ ] **Step 6: Rodar suite inteira + tsc**

Run: `npm test && npx tsc --noEmit`
Expected: verde (o campo novo no select não quebra nada).

- [ ] **Step 7: Commit**

```bash
git add lib/client-credits.ts lib/session.ts tests/client-credits.test.ts
git commit -m "feat(clientes): estado derivado da conta (saldo, prazo, grace) e role cliente"
```

---

### Task 3: `lib/client-account-db.ts` — uso da conta e reserva (Prisma)

**Files:**
- Create: `lib/client-account-db.ts`
- Test: `tests/client-account-db.test.ts`

**Interfaces:**
- Consumes: `computeAccountStatus`, tipos da Task 2.
- Produces:
  - `type ClientUsage = AccountStatus & { accountId: string; accountName: string; reserved: number; importAvailable: number }`
  - `getAccountUsage(accountId: string): Promise<ClientUsage | null>`
  - `getUsageForUser(user: SessionUser): Promise<ClientUsage | null>` — null se não for cliente/sem conta
  - `accountIdForProject(projectId: string): Promise<string | null>` — clientAccountId do DONO do projeto
  - `checkImportAllowance(projectId: string, rows: number): Promise<{ allowed: true } | { allowed: false; error: string }>`

- [ ] **Step 1: Testes que falham** (`tests/client-account-db.test.ts`, mocks no padrão `vi.hoisted` de `tests/image-claim.test.ts`)

Padrão de mock (o mesmo dos demais testes do arquivo — declare uma vez no topo):

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { accountFindUnique, consumptionCount, consumptionFindFirst, consumptionFindMany, productCount, projectFindUnique } = vi.hoisted(() => ({
  accountFindUnique: vi.fn(), consumptionCount: vi.fn(), consumptionFindFirst: vi.fn(),
  consumptionFindMany: vi.fn(), productCount: vi.fn(), projectFindUnique: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    clientAccount: { findUnique: accountFindUnique },
    creditConsumption: { count: consumptionCount, findFirst: consumptionFindFirst, findMany: consumptionFindMany },
    productReview: { count: productCount },
    project: { findUnique: projectFindUnique },
  },
}));
import { getAccountUsage, checkImportAllowance } from "@/lib/client-account-db";

beforeEach(() => { vi.clearAllMocks(); });

const contaAtiva = () => {
  accountFindUnique.mockResolvedValue({
    id: "acc1", name: "Cliente X", suspendedAt: null,
    grants: [{ credits: 100, accessDays: 30, createdAt: new Date() }],
    users: [{ id: "u1" }],
  });
  consumptionCount.mockResolvedValue(10);
  consumptionFindFirst.mockResolvedValue({ createdAt: new Date() });
  consumptionFindMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ productReviewId: `p${i}` })));
  productCount.mockResolvedValue(25); // ativos NAO consumidos (a query ja usa notIn)
};

it("getAccountUsage: deriva status e calcula reservados/importAvailable", async () => {
  contaAtiva();
  const usage = await getAccountUsage("acc1");
  expect(usage).toMatchObject({ state: "ativa", balance: 90, reserved: 25, importAvailable: 65 });
});
```

Complete o arquivo com os demais casos, no mesmo padrão (variando os mocks):
- `getAccountUsage`: conta inexistente (`accountFindUnique` → null) → retorna `null`.
- `checkImportAllowance`: projeto sem conta (`projectFindUnique` → `{ owner: { clientAccountId: null } }`) → `{ allowed: true }`.
- `checkImportAllowance`: conta em grace (grant vencido: `createdAt` 40 dias atrás, `accessDays: 30`) → `allowed: false` e `error` contendo `"renovar"`.
- `checkImportAllowance`: `rows` 70 com `importAvailable` 65 → `allowed: false` e `error` contendo `"restam 65"`.
- `checkImportAllowance`: `rows` 50 com `importAvailable` 65 → `{ allowed: true }`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/client-account-db.test.ts`

- [ ] **Step 3: Implementar `lib/client-account-db.ts`**

```ts
import { prisma } from "@/lib/prisma";
import { AccountStatus, computeAccountStatus } from "@/lib/client-credits";
import { SessionUser, isCliente } from "@/lib/session";

export type ClientUsage = AccountStatus & {
  accountId: string;
  accountName: string;
  reserved: number;        // produtos ativos (projeto fora da lixeira) ainda nao consumidos
  importAvailable: number; // quanto ainda pode IMPORTAR: balance - reserved (min 0)
};

export async function getAccountUsage(accountId: string): Promise<ClientUsage | null> {
  const account = await prisma.clientAccount.findUnique({
    where: { id: accountId },
    include: { grants: true, users: { select: { id: true } } },
  });
  if (!account) return null;

  const [consumed, lastConsumption, consumedRows] = await Promise.all([
    prisma.creditConsumption.count({ where: { clientAccountId: accountId } }),
    prisma.creditConsumption.findFirst({
      where: { clientAccountId: accountId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    prisma.creditConsumption.findMany({
      where: { clientAccountId: accountId },
      select: { productReviewId: true },
    }),
  ]);

  const status = computeAccountStatus({
    grants: account.grants,
    consumed,
    lastConsumptionAt: lastConsumption?.createdAt ?? null,
    suspendedAt: account.suspendedAt,
  });

  const ownerIds = account.users.map((u) => u.id);
  const reserved = ownerIds.length
    ? await prisma.productReview.count({
        where: {
          project: { ownerId: { in: ownerIds }, deletedAt: null },
          id: { notIn: consumedRows.map((c) => c.productReviewId) },
        },
      })
    : 0;

  return {
    ...status,
    accountId: account.id,
    accountName: account.name,
    reserved,
    importAvailable: Math.max(0, status.balance - reserved),
  };
}

export async function getUsageForUser(user: SessionUser): Promise<ClientUsage | null> {
  if (!isCliente(user) || !user.clientAccountId) return null;
  return getAccountUsage(user.clientAccountId);
}

// Conta cliente do DONO do projeto (null = projeto interno, sem limites).
export async function accountIdForProject(projectId: string): Promise<string | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { owner: { select: { clientAccountId: true } } },
  });
  return project?.owner?.clientAccountId ?? null;
}

// Reserva na importacao: so deixa importar enquanto (reservados + consumidos)
// couberem no contratado. Sem isso a Truth pagaria IA de produto infinalizavel.
export async function checkImportAllowance(
  projectId: string,
  rows: number
): Promise<{ allowed: true } | { allowed: false; error: string }> {
  const accountId = await accountIdForProject(projectId);
  if (!accountId) return { allowed: true };
  const usage = await getAccountUsage(accountId);
  if (!usage) return { allowed: true };
  if (usage.state !== "ativa") {
    return { allowed: false, error: "Plano encerrado. Fale com a Truth Commerce para renovar e voltar a importar." };
  }
  if (rows > usage.importAvailable) {
    return {
      allowed: false,
      error: `Sem cadastros suficientes: restam ${usage.importAvailable} disponíveis para importar (${usage.reserved} em andamento, ${usage.consumed} já usados de ${usage.totalCredits}). Adquira mais cadastros para continuar.`,
    };
  }
  return { allowed: true };
}
```

- [ ] **Step 4: Rodar e ver passar; depois suite + tsc**

Run: `npx vitest run tests/client-account-db.test.ts && npx tsc --noEmit`

- [ ] **Step 5: Commit**

```bash
git add lib/client-account-db.ts tests/client-account-db.test.ts
git commit -m "feat(clientes): uso da conta, reserva de importacao e helpers de banco"
```

---

### Task 4: Consumo de crédito na aprovação final

**Files:**
- Create: `lib/client-consume.ts`
- Modify: `app/api/products/[id]/ai-approval/route.ts` (após o update do status)
- Modify: `app/api/products/[id]/images/route.ts` (PATCH, após o update da imagem)
- Test: `tests/client-consume.test.ts`

**Interfaces:**
- Consumes: `finalizeProduct` + `ReportProduct` de `@/lib/product-report`; `accountIdForProject` (Task 3).
- Produces: `maybeConsumeCredit(productReviewId: string, approvedByEmail?: string | null): Promise<{ consumed: boolean }>`

- [ ] **Step 1: Testes que falham** (`tests/client-consume.test.ts`)

Mocke `prisma.productReview.findUnique` e `prisma.creditConsumption.create` (padrão `vi.hoisted`). Fábrica de produto + exemplo completo:

```ts
const agora = new Date();
const gen = { status: "ai_approved", titleSeo: "Titulo", descriptionHtml: "<p>d</p>", approvedByEmail: "c@x.com", approvedAt: agora, createdAt: agora, updatedAt: agora };
const foto = (slot: string, status = "approved") => ({ slot, status, updatedAt: agora });
const produto = (over: Record<string, unknown> = {}) => ({
  id: "p1", originalName: "Produto 1", projectId: "proj1", createdAt: agora, updatedAt: agora,
  ownImages: null,
  project: { name: "Projeto", owner: { clientAccountId: "acc1" } },
  aiGenerations: [gen],
  images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((s) => foto(s)),
  ...over,
});

it("produto de cliente finalizado: cria consumption com dados desnormalizados", async () => {
  findUnique.mockResolvedValue(produto());
  create.mockResolvedValue({ id: "c1" });
  expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: true });
  expect(create).toHaveBeenCalledWith({
    data: expect.objectContaining({ clientAccountId: "acc1", productReviewId: "p1", productName: "Produto 1", projectName: "Projeto", userEmail: "c@x.com" }),
  });
});
```

Complete com os demais casos, variando a fábrica:
- projeto sem conta (`owner.clientAccountId: null`) → `consumed: false`, `create` não chamado;
- não finalizado (só 3 fotos `approved`) → `consumed: false`;
- finalizado via fotos próprias (`images: []`, `ownImages: JSON.stringify(["a","b","c","d"])`) → consome;
- `create` rejeita com `{ code: "P2002" }` → `consumed: false` sem lançar.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/client-consume.test.ts`

- [ ] **Step 3: Implementar `lib/client-consume.ts`**

```ts
// Debita 1 cadastro quando o produto de uma conta CLIENTE fica FINALIZADO -
// mesma definicao canonica do relatorio (lib/product-report.finalizeProduct):
// copy ai_approved + 4 fotos aprovadas (ou 4+ fotos proprias). Idempotente:
// CreditConsumption.productReviewId e @unique - reaprovar nao debita 2x.
// Consumo e DEFINITIVO: desaprovar depois nao devolve credito (fecharia a
// brecha aprova -> exporta -> desaprova).
import { prisma } from "@/lib/prisma";
import { finalizeProduct, ReportProduct } from "@/lib/product-report";

export async function maybeConsumeCredit(
  productReviewId: string,
  approvedByEmail?: string | null
): Promise<{ consumed: boolean }> {
  const product = await prisma.productReview.findUnique({
    where: { id: productReviewId },
    select: {
      id: true,
      originalName: true,
      projectId: true,
      createdAt: true,
      updatedAt: true,
      ownImages: true,
      project: { select: { name: true, owner: { select: { clientAccountId: true } } } },
      aiGenerations: {
        orderBy: { createdAt: "desc" },
        select: { status: true, titleSeo: true, descriptionHtml: true, approvedByEmail: true, approvedAt: true, createdAt: true, updatedAt: true },
      },
      images: { select: { status: true, updatedAt: true } },
    },
  });
  const accountId = product?.project?.owner?.clientAccountId;
  if (!product || !accountId) return { consumed: false };

  const report: ReportProduct = {
    id: product.id,
    projectId: product.projectId,
    projectName: product.project?.name ?? null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    ownImages: product.ownImages,
    aiGenerations: product.aiGenerations,
    images: product.images,
  };
  if (!finalizeProduct(report)) return { consumed: false };

  try {
    await prisma.creditConsumption.create({
      data: {
        clientAccountId: accountId,
        productReviewId: product.id,
        productName: product.originalName,
        projectId: product.projectId,
        projectName: product.project?.name ?? null,
        userEmail: approvedByEmail ?? null,
      },
    });
    return { consumed: true };
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === "P2002") return { consumed: false }; // ja consumido
    // Aprovacao nao pode falhar por causa do ledger: loga e segue.
    console.error(`[client-consume] falha ao consumir ${productReviewId}: ${e instanceof Error ? e.message : e}`);
    return { consumed: false };
  }
}
```

- [ ] **Step 4: Ligar nos 2 endpoints de aprovação**

Em `app/api/products/[id]/ai-approval/route.ts`, imediatamente antes do `return NextResponse.json(...)` final, adicione:

```ts
  if (status === "ai_approved") await maybeConsumeCredit(id, user?.email ?? null);
```

Em `app/api/products/[id]/images/route.ts` (PATCH), antes do `return` final, adicione:

```ts
  if (status === "approved") {
    const session = await getSessionUser();
    await maybeConsumeCredit(id, session?.email ?? null);
  }
```

(O `ensureAccess` da rota já chamou `getSessionUser`; reaproveite a variável se ela estiver acessível em vez de buscar de novo.)

- [ ] **Step 5: Rodar tudo**

Run: `npx vitest run tests/client-consume.test.ts && npm test && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/client-consume.ts tests/client-consume.test.ts "app/api/products/[id]/ai-approval/route.ts" "app/api/products/[id]/images/route.ts"
git commit -m "feat(clientes): consumo idempotente de credito na aprovacao final"
```

---

### Task 5: Gates de estado — importação, mutações e login

**Files:**
- Create: `lib/client-gate.ts`
- Modify: `app/api/curation/products/bulk/route.ts` (reserva antes do loop)
- Modify: `app/api/import/bling/route.ts` (POST: gate de estado + disponibilidade)
- Modify: `app/api/products/generate-all/route.ts` (gate)
- Modify: `app/api/products/[id]/image-approval/route.ts` (gate — dispara geração paga)
- Modify: `app/api/products/[id]/ai-approval/route.ts` (gate)
- Modify: `app/api/products/[id]/images/route.ts` (gate no PATCH)
- Modify: `app/api/auth/login/route.ts` (conta bloqueada não loga)
- Test: `tests/client-gate.test.ts`

**Interfaces:**
- Consumes: `accountIdForProject`, `getAccountUsage`, `checkImportAllowance` (Task 3).
- Produces:
  - `gateProjectMutation(projectId: string | null | undefined): Promise<NextResponse | null>` — null = permitido; 403 quando o dono do projeto é conta cliente fora de `ativa`.
  - `loginBlockMessage(clientAccountId: string | null): Promise<string | null>` — mensagem de bloqueio ou null.

- [ ] **Step 1: Testes que falham** (`tests/client-gate.test.ts`)

Mocke `@/lib/client-account-db` inteiro:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { accountIdForProject, getAccountUsage } = vi.hoisted(() => ({
  accountIdForProject: vi.fn(), getAccountUsage: vi.fn(),
}));
vi.mock("@/lib/client-account-db", () => ({ accountIdForProject, getAccountUsage }));
import { gateProjectMutation, loginBlockMessage } from "@/lib/client-gate";

beforeEach(() => { vi.clearAllMocks(); });

it("gateProjectMutation: projeto interno (sem conta) -> null", async () => {
  accountIdForProject.mockResolvedValue(null);
  expect(await gateProjectMutation("proj1")).toBeNull();
});
it("gateProjectMutation: conta ativa -> null", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "ativa" });
  expect(await gateProjectMutation("proj1")).toBeNull();
});
it("gateProjectMutation: conta em grace -> 403 com mensagem de renovacao", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "grace" });
  const res = await gateProjectMutation("proj1");
  expect(res?.status).toBe(403);
  expect((await res!.json()).error).toContain("renove");
});
it("gateProjectMutation: conta bloqueada -> 403", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "bloqueada" });
  expect((await gateProjectMutation("proj1"))?.status).toBe(403);
});
it("loginBlockMessage: sem conta -> null; grace ainda loga", async () => {
  expect(await loginBlockMessage(null)).toBeNull();
  getAccountUsage.mockResolvedValue({ state: "grace" });
  expect(await loginBlockMessage("acc1")).toBeNull();
});
it("loginBlockMessage: conta bloqueada -> mensagem", async () => {
  getAccountUsage.mockResolvedValue({ state: "bloqueada" });
  expect(await loginBlockMessage("acc1")).toContain("renovar");
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/client-gate.test.ts`

- [ ] **Step 3: Implementar `lib/client-gate.ts`**

```ts
// Gates de ESTADO da conta cliente. Em "grace" o cliente ainda loga, le e
// exporta - mas nao muta conteudo (importar, gerar, aprovar). Em "bloqueada"
// nem loga. Projetos internos (dono sem conta) passam direto.
import { NextResponse } from "next/server";
import { accountIdForProject, getAccountUsage } from "@/lib/client-account-db";

const RENEW_MSG = "Plano encerrado. Você ainda pode ver e exportar seus produtos; para importar, gerar ou aprovar, fale com a Truth Commerce e renove o plano.";

export async function gateProjectMutation(projectId: string | null | undefined): Promise<NextResponse | null> {
  if (!projectId) return null;
  const accountId = await accountIdForProject(projectId);
  if (!accountId) return null;
  const usage = await getAccountUsage(accountId);
  if (!usage || usage.state === "ativa") return null;
  return NextResponse.json({ ok: false, error: RENEW_MSG }, { status: 403 });
}

export async function loginBlockMessage(clientAccountId: string | null): Promise<string | null> {
  if (!clientAccountId) return null;
  const usage = await getAccountUsage(clientAccountId);
  if (!usage || usage.state !== "bloqueada") return null;
  return "Conta desativada: o plano encerrou. Fale com a Truth Commerce para renovar o acesso.";
}
```

- [ ] **Step 4: Ligar nas rotas**

- `app/api/curation/products/bulk/route.ts` — depois de validar as colunas e antes do loop de `importRow`:

```ts
  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;
  const allowance = await checkImportAllowance(project.id, rows.length);
  if (!allowance.allowed) return NextResponse.json({ ok: false, error: allowance.error }, { status: 403 });
```

- `app/api/import/bling/route.ts` (POST) — depois do check de conexão: `gateProjectMutation(project.id)`; e bloqueie também quando `checkImportAllowance(project.id, 1)` não permitir (o import do Bling não sabe o total antes; exigir ao menos 1 disponível impede começar já estourado).
- `app/api/products/generate-all/route.ts`, `app/api/products/[id]/image-approval/route.ts`, `app/api/products/[id]/ai-approval/route.ts`, `app/api/products/[id]/images/route.ts` (PATCH) — carregue o `projectId` do produto (as rotas de produto já buscam o produto; use o `projectId` dele) e aplique `const gate = await gateProjectMutation(projectId); if (gate) return gate;` antes da mutação.
- `app/api/auth/login/route.ts` — depois de `verifyPassword` passar e antes de assinar o token:

```ts
  const blockMsg = await loginBlockMessage(user.clientAccountId);
  if (blockMsg) return NextResponse.json({ ok: false, error: blockMsg }, { status: 403 });
```

(`user` vem de `prisma.user.findUnique` — o campo `clientAccountId` já existe no model desde a Task 1; não precisa mudar o select porque a query pega o registro inteiro.)

- [ ] **Step 5: Rodar tudo**

Run: `npx vitest run tests/client-gate.test.ts && npm test && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/client-gate.ts tests/client-gate.test.ts app/api/curation/products/bulk/route.ts app/api/import/bling/route.ts app/api/products/generate-all/route.ts "app/api/products/[id]/image-approval/route.ts" "app/api/products/[id]/ai-approval/route.ts" "app/api/products/[id]/images/route.ts" app/api/auth/login/route.ts
git commit -m "feat(clientes): gates de estado em importacao, geracao, aprovacao e login"
```

---

### Task 6: Projetos compartilhados na conta — `ensureProjectAccess`

**Files:**
- Modify: `lib/project-context.ts` (novo `ensureProjectAccess` async; **remover** o export de `canAccessProject`)
- Modify: os ~34 arquivos que importam `canAccessProject` (lista via `grep -rl "canAccessProject" app/`)
- Test: `tests/project-access.test.ts`

**Interfaces:**
- Produces: `ensureProjectAccess(user: SessionUser, project: Pick<Project, "ownerId">): Promise<boolean>` — admin: sempre; dono: sempre; cliente: também se o dono do projeto pertencer à MESMA `clientAccount`.
- **Por que renomear:** trocar uma função sync por async mantendo o nome deixaria `if (!canAccessProject(...))` compilando com `Promise` truthy — furo de segurança silencioso. Removendo o export antigo, todo call site esquecido vira erro de compilação.

- [ ] **Step 1: Testes que falham** (`tests/project-access.test.ts`)

Mocke `prisma.user.findUnique`. Fábrica de usuário + exemplo completo:

```ts
const user = (over: Partial<import("@/lib/session").SessionUser> = {}) => ({
  id: "u1", email: "u@x.com", name: null, role: "operador", theme: null, clientAccountId: null, ...over,
});

it("cliente acessa projeto de OUTRO usuario da MESMA conta", async () => {
  findUnique.mockResolvedValue({ clientAccountId: "acc1" }); // conta do dono do projeto
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { ownerId: "u2" });
  expect(ok).toBe(true);
});
```

Complete com: admin → `true` sem consultar o banco; dono (`ownerId === user.id`) → `true`; operador em projeto alheio → `false`; cliente com conta DIFERENTE do dono (`findUnique` → `{ clientAccountId: "acc2" }`) → `false`; cliente sem `clientAccountId` → `false` sem consultar o banco.

- [ ] **Step 2: Rodar e ver falhar**

- [ ] **Step 3: Implementar em `lib/project-context.ts`**

```ts
// Acesso a projeto: admin ve tudo; dono ve o seu; usuarios CLIENTE da mesma
// conta compartilham os projetos entre si (a conta e a empresa). Async porque
// o caso cliente consulta a conta do dono. NAO exporte versao sync - call site
// esquecido tem que quebrar a compilacao, nao passar em silencio.
export async function ensureProjectAccess(user: SessionUser, project: Pick<Project, "ownerId">): Promise<boolean> {
  if (isAdmin(user) || project.ownerId === user.id) return true;
  if (user.role === "cliente" && user.clientAccountId) {
    const owner = await prisma.user.findUnique({ where: { id: project.ownerId }, select: { clientAccountId: true } });
    return owner?.clientAccountId === user.clientAccountId;
  }
  return false;
}
```

Atualize `getCurrentProject` e `resolveAccessibleProject` para `await ensureProjectAccess(...)`.

- [ ] **Step 4: Atualizar TODOS os call sites**

Run: `grep -rl "canAccessProject" app/ lib/` e troque cada `canAccessProject(user, project)` por `await ensureProjectAccess(user, project)` (funções chamadoras podem precisar virar async — a maioria já é). Depois:

Run: `npx tsc --noEmit`
Expected: zero referências a `canAccessProject` (o compilador aponta qualquer esquecida).

- [ ] **Step 5: Rodar tudo**

Run: `npm test && npx tsc --noEmit && npm run build`

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(clientes): projetos compartilhados entre logins da mesma conta"
```

---

### Task 7: Worker gera os 4 slots para clientes; robô exclui clientes

**Files:**
- Modify: `lib/text-image-eligibility.ts` (nova `pendingWorkerSlots`)
- Modify: `lib/image-roles.ts` (helper `modelForSlot`)
- Modify: `scripts/text-image-worker.ts`
- Modify: `app/api/images/pending/route.ts` (403 para projeto de cliente)
- Modify: `app/api/images/robot-token/route.ts` e `app/api/images/robot-launcher/route.ts` (403 para role cliente)
- Test: `tests/text-image-eligibility.test.ts` (ampliar), `tests/image-roles.test.ts` (ampliar)

**Interfaces:**
- Consumes: `ALL_SLOTS`, `TEXT_SLOTS`, `ROLE_DEFAULTS`, `slotRole` de `@/lib/image-roles`; `isCliente` (Task 2).
- Produces:
  - `pendingWorkerSlots(images: ImageRow[], now: number, opts?: { allSlots?: boolean; staleMs?: number }): string[]` — com `allSlots: true` considera os 4 slots (cliente); default mantém só os de texto. `pendingTextSlots` vira wrapper e continua exportada.
  - `modelForSlot(slot: string): { model: string; quality: string }` — texto: envs `OPENAI_IMAGE_MODEL_TEXT`/`OPENAI_IMAGE_QUALITY_TEXT` (defaults atuais); fotográfico: envs novas `OPENAI_IMAGE_MODEL_PHOTO`/`OPENAI_IMAGE_QUALITY_PHOTO` (default `ROLE_DEFAULTS.photographic` = `gpt-image-2`/`medium`).

- [ ] **Step 1: Testes que falham**

Em `tests/text-image-eligibility.test.ts`, adicione:

```ts
const img = (slot: string, status: string) => ({ slot, status, updatedAt: new Date() });

it("pendingWorkerSlots com allSlots: devolve os 4 slots faltantes na ordem canonica", () => {
  expect(pendingWorkerSlots([], Date.now(), { allSlots: true })).toEqual(
    ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]);
});
it("pendingWorkerSlots sem allSlots: identico a pendingTextSlots", () => {
  const images = [img("2-especificacoes", "approved")];
  expect(pendingWorkerSlots(images, Date.now())).toEqual(pendingTextSlots(images, Date.now()));
});
it("pendingWorkerSlots com allSlots: aprovado nao volta; rejeitado volta", () => {
  const images = [img("1-fundo-branco", "approved"), img("4-ambientada", "rejected")];
  expect(pendingWorkerSlots(images, Date.now(), { allSlots: true })).toEqual(
    ["2-especificacoes", "3-avaliacoes", "4-ambientada"]);
});
```

Em `tests/image-roles.test.ts`, adicione:

```ts
it("modelForSlot: fotografico usa default gpt-image-2/medium; texto respeita env", () => {
  delete process.env.OPENAI_IMAGE_MODEL_PHOTO;
  expect(modelForSlot("1-fundo-branco")).toEqual({ model: "gpt-image-2", quality: "medium" });
  process.env.OPENAI_IMAGE_MODEL_TEXT = "modelo-x";
  expect(modelForSlot("2-especificacoes").model).toBe("modelo-x");
  delete process.env.OPENAI_IMAGE_MODEL_TEXT;
});

it("buildPrompt gera prompt nao-vazio para os 4 slots com target openai", async () => {
  const { buildPrompt, IMAGE_SET } = await import("../scripts/image-prompt.mjs");
  for (const img of IMAGE_SET) {
    const prompt = buildPrompt(img, { title: "Produto", desc: "Descricao", imageCount: 1, artDirection: null, correction: "", target: "openai", sceneOnly: false });
    expect(String(prompt).length, `slot ${img.key}`).toBeGreaterThan(50);
  }
});
```

(O segundo teste importa `buildPrompt`/`IMAGE_SET` de `scripts/image-prompt.mjs` — mesmo import do worker — e garante que os slots 1/4, hoje só usados pelo robô Codex, produzem prompt válido para OpenAI. Se falhar, o prompt precisa de ajuste em `scripts/image-prompt.mjs` para aceitar `target: "openai"` nos fotográficos — investigue antes de seguir.)

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/text-image-eligibility.test.ts tests/image-roles.test.ts`

- [ ] **Step 3: Implementar libs**

`lib/text-image-eligibility.ts` — generalize a função atual:

```ts
import { ALL_SLOTS, TEXT_SLOTS } from "@/lib/image-roles";

export function pendingWorkerSlots(
  images: ImageRow[],
  now: number,
  opts: { allSlots?: boolean; staleMs?: number } = {}
): string[] {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const universe = opts.allSlots ? ALL_SLOTS : TEXT_SLOTS;
  const blocked = new Set(
    images
      .filter((i) => {
        if (i.status === "rejected") return false;
        if (i.status === "generating") return now - i.updatedAt.getTime() < staleMs;
        return true;
      })
      .map((i) => i.slot)
  );
  return universe.filter((s) => !blocked.has(s));
}

export function pendingTextSlots(images: ImageRow[], now: number, staleMs = DEFAULT_STALE_MS): string[] {
  return pendingWorkerSlots(images, now, { staleMs });
}
```

`lib/image-roles.ts` — adicione:

```ts
// Modelo/qualidade por slot: cards de texto e fotos usam contas de env
// separadas porque erram coisas diferentes (texto: acento; foto: fidelidade).
export function modelForSlot(slot: string): { model: string; quality: string } {
  const role = slotRole(slot) ?? "text";
  if (role === "photographic") {
    return {
      model: process.env.OPENAI_IMAGE_MODEL_PHOTO || ROLE_DEFAULTS.photographic.model,
      quality: process.env.OPENAI_IMAGE_QUALITY_PHOTO || ROLE_DEFAULTS.photographic.quality,
    };
  }
  return {
    model: process.env.OPENAI_IMAGE_MODEL_TEXT || ROLE_DEFAULTS.text.model,
    quality: process.env.OPENAI_IMAGE_QUALITY_TEXT || ROLE_DEFAULTS.text.quality,
  };
}
```

- [ ] **Step 4: Worker (`scripts/text-image-worker.ts`)**

1. Na query de `runCycle`, no select do project owner, adicione `clientAccountId: true` (fica `owner: { select: { email: true, teamId: true, clientAccountId: true } }`).
2. Em `processProduct` e no filtro `eligible`, calcule `const isClient = Boolean(product.project?.owner?.clientAccountId);` e troque `pendingTextSlots(product.images, now)` por `pendingWorkerSlots(product.images, now, { allSlots: isClient })`.
3. Dentro do loop de slots, troque o `model`/`quality` globais por `const { model, quality } = modelForSlot(slot);` nas chamadas `generateOpenAiImage`, `estimateImageUsd` e `recordPaidImage` (as variáveis globais continuam existindo só para o log de inicialização).
4. Composição: slots fotográficos NUNCA passam por `renderInfoCard` — para eles use sempre `finalizeAiCard(result.pngBytes, maxBytes)` (o `sceneOnly`/`TEXT_CARD_MODE` só se aplica quando `slotRole(slot) === "text"`).
5. `buildPrompt`: mantenha `target: "openai"`; para slots fotográficos passe também `sceneOnly: false`.

- [ ] **Step 5: Rotas do robô**

`app/api/images/pending/route.ts` — logo após validar o token, antes da query de produtos:

```ts
  const project = await prisma.project.findUnique({
    where: { id: payload.projectId },
    select: { owner: { select: { clientAccountId: true } } },
  });
  if (project?.owner?.clientAccountId) {
    return NextResponse.json(
      { ok: false, error: "Projetos de contas cliente geram as 4 fotos no servidor - o robô local não se aplica." },
      { status: 403 }
    );
  }
```

`app/api/images/robot-token/route.ts` e `robot-launcher/route.ts` — após obter o usuário da sessão:

```ts
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Contas cliente não usam o robô de fotos." }, { status: 403 });
```

- [ ] **Step 6: Dry-run do worker**

Run: `npx tsx scripts/text-image-worker.ts --dry --limit 1`
Expected: roda sem exceção (sem produto elegível é ok; o objetivo é validar imports/tipos em runtime).

- [ ] **Step 7: Rodar tudo**

Run: `npm test && npx tsc --noEmit`

- [ ] **Step 8: Commit**

```bash
git add lib/text-image-eligibility.ts lib/image-roles.ts scripts/text-image-worker.ts app/api/images/pending/route.ts app/api/images/robot-token/route.ts app/api/images/robot-launcher/route.ts tests/
git commit -m "feat(clientes): worker gera 4 fotos pagas para contas cliente; robo exclui clientes"
```

---

### Task 8: APIs admin — contas, grants e usuários cliente

**Files:**
- Create: `app/api/clientes/route.ts` (GET lista com uso; POST cria conta)
- Create: `app/api/clientes/[id]/route.ts` (GET detalhe; PATCH nome/notas/suspensão)
- Create: `app/api/clientes/[id]/grants/route.ts` (POST concede pacote)
- Modify: `app/api/users/route.ts` (POST aceita role `cliente` com `clientAccountId` + `teamId` obrigatórios)
- Test: `tests/clientes-api.test.ts`

**Interfaces:**
- Consumes: `getAccountUsage` (Task 3), `isAdmin`, `getSessionUser`.
- Produces (contratos JSON):
  - `GET /api/clientes` → `{ ok, accounts: Array<{ id, name, notes, suspendedAt, users: [{id,email,name}], usage: ClientUsage }> }`
  - `POST /api/clientes` body `{ name, notes? }` → `{ ok, account }`
  - `GET /api/clientes/[id]` → `{ ok, account, usage, grants: CreditGrant[], consumptions: CreditConsumption[] (últimos 100) }`
  - `PATCH /api/clientes/[id]` body `{ name?, notes?, suspended?: boolean }` → `{ ok }` (suspended true/false seta/limpa `suspendedAt`; grava `AuditLog` action `client.suspend`/`client.reactivate`)
  - `POST /api/clientes/[id]/grants` body `{ credits: number>0, accessDays: number>0, amountBrl?, note? }` → `{ ok, grant }` (grava `AuditLog` action `client.grant` com detail JSON `{credits, accessDays, amountBrl}`)

- [ ] **Step 1: Testes que falham** (`tests/clientes-api.test.ts`)

Mocke prisma e `@/lib/session` (getSessionUser retornando admin/operador). Casos: não-admin → 403 em todas; POST conta sem nome → 400; POST grant com credits ≤ 0 → 400; POST grant válido cria linha + AuditLog; PATCH suspended=true seta suspendedAt; POST /api/users com role cliente sem clientAccountId ou sem teamId → 400; com ambos → cria com role "cliente". Escreva os testes chamando os handlers exportados (`GET`/`POST`/`PATCH`) com `Request` construído à mão, como fazem os testes de rota existentes (veja `tests/health-route.test.ts` e `tests/api-products-list.test.ts` para o padrão).

- [ ] **Step 2: Rodar e ver falhar**

- [ ] **Step 3: Implementar as rotas**

Siga o esqueleto de `app/api/users/route.ts` (guard `isAdmin` no topo, `NextResponse.json`, `dynamic = "force-dynamic"`). No `POST /api/users`, adicione:

```ts
  const role = payload.role === "admin" ? "admin" : payload.role === "cliente" ? "cliente" : "operador";
  const clientAccountId = payload.clientAccountId ? String(payload.clientAccountId) : null;
  const teamId = payload.teamId ? String(payload.teamId) : null;
  if (role === "cliente") {
    if (!clientAccountId) return NextResponse.json({ ok: false, error: "Usuário cliente precisa de uma conta cliente." }, { status: 400 });
    if (!teamId) return NextResponse.json({ ok: false, error: "Usuário cliente precisa de um time (conta OpenAI) para gerar as 4 fotos." }, { status: 400 });
  }
```

e inclua `clientAccountId`/`teamId` no `create` (valide que existem com `findUnique` → 400 se não).

- [ ] **Step 4: Rodar tudo**

Run: `npx vitest run tests/clientes-api.test.ts && npm test && npx tsc --noEmit`

- [ ] **Step 5: Commit**

```bash
git add app/api/clientes/ app/api/users/route.ts tests/clientes-api.test.ts
git commit -m "feat(clientes): APIs de contas, concessao de pacotes e usuarios cliente"
```

---

### Task 9: Página `/clientes` (admin)

**Files:**
- Create: `app/clientes/page.tsx` (server component, admin-only)
- Create: `components/clientes/ClientesManager.tsx` (client component)

> O item "Clientes" na sidebar entra APENAS na Task 10 (que introduz a prop `role` e o filtro). Nesta task a página é acessível pela URL direta.

**Interfaces:**
- Consumes: `GET/POST /api/clientes`, `PATCH /api/clientes/[id]`, `POST /api/clientes/[id]/grants`, `POST /api/users` (Task 8); componentes `Panel`, `Chip`, `Kicker`, `StatTile` de `@/components/hud`.

- [ ] **Step 1: Page server-side**

`app/clientes/page.tsx`: `getSessionUser()` → sem user `redirect("/login")`, não-admin `redirect("/dashboard")`. Carrega contas + uso via as MESMAS funções do banco (`prisma.clientAccount.findMany` + `getAccountUsage` por conta — não faça fetch interno da própria API). Passa como props ao `ClientesManager`.

- [ ] **Step 2: `ClientesManager` (client)**

Estrutura: lista de contas (tabela: nome, nº usuários, saldo `consumido/contratado`, reservados, validade, `<Chip tone>` do estado — `ok`=ativa, `warn`=grace, `danger`=bloqueada) + painel de detalhe ao selecionar (usuários da conta, histórico de grants com valor, últimos consumos) + ações:
- "Nova conta" (nome + notas) → `POST /api/clientes`;
- "Conceder pacote" com **presets** (constante local `PRESETS = [{ label: "Plano 100 · 30 dias", credits: 100, accessDays: 30 }]` — botões que só preenchem os inputs credits/accessDays/amountBrl) → `POST /api/clientes/[id]/grants`;
- "Novo usuário" (email, nome, senha, time via `GET /api/teams`) → `POST /api/users` com `role: "cliente"` + `clientAccountId`;
- "Suspender"/"Reativar" → `PATCH /api/clientes/[id]`.
Após cada ação: `router.refresh()`. Estilo: copie a estrutura de formulários/tabelas de `app/settings/page.tsx` e seus componentes (mesmos paddings, `rounded-card`, tokens de cor).

- [ ] **Step 3: Verificação manual**

Run: `npm run dev` → `http://localhost:3000/clientes` com um admin: criar conta, conceder pacote, criar usuário cliente, suspender/reativar. Conferir os chips de estado.

- [ ] **Step 4: Rodar portões e commitar**

Run: `npm test && npx tsc --noEmit && npm run build`

```bash
git add app/clientes/ components/clientes/ components/AppShell.tsx
git commit -m "feat(clientes): tela admin de contas cliente com pacotes e presets"
```

---

### Task 10: Sidebar por role + bloqueio de páginas e APIs fora do escopo

**Files:**
- Modify: `components/AppShell.tsx` (prop `role?: string`; filtro dos grupos)
- Modify: as 18 páginas que usam `<AppShell>` (passar `role={user.role}`; a lista: `grep -rl "<AppShell" app/`)
- Modify (redirect cliente → `/dashboard`): `app/sourcing/page.tsx`, `app/ranking/page.tsx`, `app/precificacao/page.tsx`, `app/precificacao/historico/page.tsx`, `app/robo/page.tsx`, `app/relatorios/page.tsx`, `app/settings/page.tsx` (seções admin já protegidas; cliente mantém acesso à página só se ela for de preferências pessoais — confira: se houver gestão de usuários/times ali, proteja essas seções com `isAdmin`, não a página)
- Modify (403 cliente): `app/api/pricing/process/route.ts`, `app/api/pricing/runs/route.ts`, `app/api/projects/[id]/generate-ml-prices/route.ts`, `app/api/products/[id]/market/route.ts`, `app/api/sourcing/batches/route.ts`, `app/api/sourcing/batches/[id]/route.ts`, `app/api/sourcing/batches/[id]/analyze-item/route.ts`, `app/api/sourcing/analyze/route.ts`, `app/api/sourcing/items/[id]/route.ts`, `app/api/ranking/search/route.ts`, `app/api/ranking/opportunity/route.ts`
- Test: `tests/appshell-role.test.ts`

**Interfaces:**
- Consumes: `isCliente` (Task 2).
- Produces: `AppShell` aceita `role?: string`; helper exportado `navGroupsForRole(role?: string)` (função pura no mesmo arquivo, para teste).

- [ ] **Step 1: Teste que falha** (`tests/appshell-role.test.ts`)

```ts
import { describe, it, expect } from "vitest";
import { navGroupsForRole } from "@/components/AppShell";

describe("navGroupsForRole", () => {
  it("cliente: sem grupo Análises e sem Robô de fotos; mantém Bling/Olist", () => {
    const groups = navGroupsForRole("cliente");
    const labels = groups.flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Robô de fotos");
    expect(groups.find((g) => g.title === "Análises")).toBeUndefined();
    expect(labels).toEqual(expect.arrayContaining(["Projetos", "Importar", "Produtos", "Progresso", "Bling", "Olist"]));
  });
  it("admin: ve tudo, incluindo Clientes", () => {
    const labels = navGroupsForRole("admin").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain("Clientes");
    expect(labels).toContain("Robô de fotos");
  });
  it("operador: ve tudo menos Clientes", () => {
    const labels = navGroupsForRole("operador").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Clientes");
    expect(labels).toContain("Análise de produtos");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

- [ ] **Step 3: Implementar**

Em `AppShell.tsx`, exporte:

```ts
export function navGroupsForRole(role?: string) {
  return navGroups
    .map((group) => {
      if (role === "cliente" && group.title === "Análises") return null;
      const items = group.items.filter((item) => {
        if (item.href === "/robo" && role === "cliente") return false;
        if (item.href === "/clientes" && role !== "admin") return false;
        return true;
      });
      return items.length ? { ...group, items } : null;
    })
    .filter((g): g is (typeof navGroups)[number] => g !== null);
}
```

Adicione `{ href: "/clientes", label: "Clientes", icon: Users }` (icone `Users` de lucide) ao grupo "Conexões"? Não — crie grupo `{ title: "Administração", items: [...] }` só com Clientes (aparece apenas para admin pelo filtro). `SidebarContent` recebe `role` via prop de `AppShell` e usa `navGroupsForRole(role)`.

Nas 18 páginas: `<AppShell role={user.role}>` (todas já carregam `user` via `getSessionUser`; nas que não carregam, adicione o load + redirect de login que as outras já fazem).

Redirects: no topo de cada página listada, depois do load do user: `if (isCliente(user)) redirect("/dashboard");`.

APIs 403: no topo de cada handler listado, depois do `getSessionUser`:

```ts
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
```

- [ ] **Step 4: Rodar tudo**

Run: `npm test && npx tsc --noEmit && npm run build`

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(clientes): sidebar por role e bloqueio de analises/robo para clientes"
```

---

### Task 11: Card "Meu plano" + banner de grace

**Files:**
- Create: `components/clientes/PlanCard.tsx` (recebe `ClientUsage` por props — sem fetch)
- Create: `components/clientes/PlanBanner.tsx` (idem)
- Modify: `app/dashboard/page.tsx` (card + banner), `app/projects/page.tsx`, `app/import/page.tsx`, `app/products/page.tsx` (banner)

**Interfaces:**
- Consumes: `getUsageForUser` (Task 3), `ClientUsage`.
- Produces: `<PlanCard usage={ClientUsage} />`, `<PlanBanner usage={ClientUsage} />` (banner renderiza `null` quando estado `ativa` sem aviso pendente).

- [ ] **Step 1: PlanCard**

Painel (`Panel` de hud) com: `StatTile` de saldo (`{balance}` de `{totalCredits}`), barra de progresso do consumo (mesmo padrão do `UsageGauge` de `app/usage/page.tsx`: barra `var(--line)` + fill por tom), reservados, validade formatada `dd/MM/yyyy`, `<Chip tone>` do estado. Avisos: se `balance <= totalCredits * 0.1` ou validade a ≤ 5 dias → linha `tone="warn"` "Seu plano está acabando — fale com a Truth para renovar.".

- [ ] **Step 2: PlanBanner**

Se `state === "grace"`: faixa full-width no topo do conteúdo (background `color-mix(in srgb, var(--warn) 15%, transparent)`, borda `var(--warn)`): `Seu plano terminou — você pode revisar e exportar até {graceUntil formatado}. Para voltar a importar e gerar, renove com a Truth Commerce.` Caso contrário `null`.

- [ ] **Step 3: Ligar nas páginas**

Nas 4 páginas: `const usage = await getUsageForUser(user);` e renderize `{usage && <PlanBanner usage={usage} />}` no topo do conteúdo; no dashboard, adicione também `{usage && <PlanCard usage={usage} />}` acima dos KPIs atuais. (Para operador/admin `usage` é null e nada muda.)

- [ ] **Step 4: Verificação manual + portões**

Run: `npm run dev` — logue com um usuário cliente de teste (crie via /clientes) e confira card, banner (manipule o grant no banco para simular grace: `accessDays` 0) e a sidebar reduzida.
Run: `npm test && npx tsc --noEmit && npm run build`

- [ ] **Step 5: Commit**

```bash
git add components/clientes/ app/dashboard/page.tsx app/projects/page.tsx app/import/page.tsx app/products/page.tsx
git commit -m "feat(clientes): card meu plano e banner de grace para o cliente"
```

---

### Task 12: Relatório "Clientes" em `/usage` (uso × custo × receita × margem)

**Files:**
- Create: `lib/client-report.ts` (agregação pura) + `components/usage/ClientAccountsSection.tsx`
- Modify: `app/usage/page.tsx`
- Test: `tests/client-report.test.ts`

**Interfaces:**
- Consumes: `ClientUsage` (Task 3), `usdToBrl` de `@/lib/image-cost`.
- Produces: `buildClientReportRow(input: { usage: ClientUsage; costUsd: number; revenueBrl: number; brlPerUsd: number }): { costBrl: number; marginBrl: number; marginPct: number | null }` (pura, testável).

- [ ] **Step 1: Teste que falha** (`tests/client-report.test.ts`)

```ts
const usage = {
  state: "ativa" as const, totalCredits: 100, consumed: 10, balance: 90,
  validUntil: new Date(), limitReachedAt: null, graceUntil: null,
  accountId: "acc1", accountName: "Cliente X", reserved: 5, importAvailable: 85,
};

it("margem = receita - custo em BRL; pct sobre a receita", () => {
  const row = buildClientReportRow({ usage, costUsd: 100, revenueBrl: 1497, brlPerUsd: 5.5 });
  expect(row.costBrl).toBeCloseTo(550);
  expect(row.marginBrl).toBeCloseTo(947);
  expect(row.marginPct).toBeCloseTo(63.3, 1);
});
it("sem receita registrada: marginPct null (nao divide por zero)", () => {
  const row = buildClientReportRow({ usage, costUsd: 100, revenueBrl: 0, brlPerUsd: 5.5 });
  expect(row.marginPct).toBeNull();
  expect(row.marginBrl).toBeCloseTo(-550);
});
```

- [ ] **Step 2: Implementar e ligar**

`lib/client-report.ts` implementa a função acima (`marginPct = revenueBrl > 0 ? (marginBrl / revenueBrl) * 100 : null`). Em `app/usage/page.tsx` (admin already), carregue: todas as contas (`prisma.clientAccount.findMany` com users), `getAccountUsage` por conta, custo `prisma.paidImageLog.aggregate({ _sum: { costUsd: true }, where: { userId: { in: ownerIds } } })`, receita `prisma.creditGrant.aggregate({ _sum: { amountBrl: true }, where: { clientAccountId } })`. Renderize `<ClientAccountsSection rows={...} />`: tabela — conta, contratado, consumido, saldo, reservado, validade, estado (Chip), custo IA (R$), receita (R$), margem (R$ e %). Rodapé com totais. `BRL_PER_USD` do env (default 5.5, mesmo do worker).

- [ ] **Step 3: Rodar tudo**

Run: `npx vitest run tests/client-report.test.ts && npm test && npx tsc --noEmit && npm run build`

- [ ] **Step 4: Commit**

```bash
git add lib/client-report.ts components/usage/ClientAccountsSection.tsx app/usage/page.tsx tests/client-report.test.ts
git commit -m "feat(clientes): relatorio de uso, custo, receita e margem por conta em /usage"
```

---

### Task 13: `AUTH_SECRET` obrigatório

**Files:**
- Modify: `lib/auth-token.ts` (remover fallback `ML_CLIENT_SECRET`)
- Modify: `.env.example` (adicionar `AUTH_SECRET`)
- Test: ajustar setup de testes que assinam token (se algum quebrar por env ausente)

- [ ] **Step 1: Remover o fallback**

Em `lib/auth-token.ts`:

```ts
function secret() {
  const value = process.env.AUTH_SECRET || "";
  if (!value) throw new Error("Defina AUTH_SECRET no ambiente (segredo proprio de sessao - nao reuse chaves de API).");
  return value;
}
```

- [ ] **Step 2: `.env.example`**

Adicione:

```
# Segredo de assinatura de sessao/tokens (obrigatorio). Gere com: openssl rand -hex 32
AUTH_SECRET=
```

- [ ] **Step 3: Testes**

Run: `npm test` — se algum teste falhar por falta da env, defina `process.env.AUTH_SECRET = "test-secret"` no `beforeAll` do teste afetado (ou em `vitest.config.ts` → `test.env` se for geral).

- [ ] **Step 4: Portões + commit**

Run: `npm test && npx tsc --noEmit && npm run build`

```bash
git add lib/auth-token.ts .env.example vitest.config.ts tests/
git commit -m "fix(auth): AUTH_SECRET obrigatorio - remove fallback para ML_CLIENT_SECRET"
```

> **ATENÇÃO ROLLOUT:** em produção, definir `AUTH_SECRET` no env do **app** no EasyPanel ANTES do redeploy desta branch (senão o app não sobe). Todas as sessões e tokens de robô existentes invalidam — todo mundo refaz login e os zips de robô baixados precisam ser rebaixados.

---

### Task 14: Revisão final da branch + portões

- [ ] **Step 1:** `git log --oneline origin/main..HEAD` e `git diff origin/main --stat` — revisar a branch inteira contra o spec (checklist: cada linha da tabela "Decisões de produto" tem código correspondente?).
- [ ] **Step 2:** Run: `npm test && npx tsc --noEmit && npm run build` — os três limpos.
- [ ] **Step 3:** Smoke manual (dev): fluxo completo com uma conta cliente de teste — criar conta → grant 5/30d → usuário cliente → login → importar 3 (ok) → tentar importar 3 de novo (bloqueia: reserva) → aprovar copy + 4 fotos de 1 produto → conferir consumo em /clientes e /usage → zerar prazo no banco → conferir grace (banner + import 403 + export ok) → conferir login bloqueado após grace (ajustando datas no banco).
- [ ] **Step 4:** Não pushar nem mergear — apresentar para o Matheus revisar (a `main` é protegida por convenção: Filipe pusha direto, sempre `git fetch` antes do merge).

## Rollout (fora do código — checklist do Matheus)

1. Criar Team "Clientes" no app com `keyEnvVar = TEAM_CLIENTES_KEY`; criar a conta OpenAI dedicada e colocar `TEAM_CLIENTES_KEY` no env do **app** e do **worker** no EasyPanel.
2. Definir `AUTH_SECRET` no env do app ANTES do deploy (Task 13). Todo mundo refaz login.
3. Merge em `main` (fetch antes — Filipe pusha direto) + redeploy do **app** (roda `prisma migrate deploy` sozinho) e do **worker**.
4. QA manual em produção: fluxo da conta cliente de teste (mesmo roteiro do smoke da Task 14).
5. Pendência de segurança correlata: repo ainda é público (`FilipeSodreTruth/AUTOMATRUTH`) — com cliente pagante, priorizar torná-lo privado (quebra o instalador do robô Mac; ver ESTADO.md).
6. Atualizar `Cerebro/automatruth/ESTADO.md` e `Cerebro/STATUS.md`.
