# Compartilhamento de projetos entre operadores — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que o dono de um projeto (ou um admin) dê acesso completo
a outro operador interno, sem precisar ser admin nem dividir login.

**Architecture:** Uma tabela nova (`ProjectCollaborator`, associação simples
projeto↔usuário) alimenta o gate de acesso central já existente
(`ensureProjectAccess` em `lib/project-context.ts`), consultado por ~130
rotas de API — colaborador ganha acesso completo (igual dono) em quase tudo
sem precisar tocar rota por rota. Duas listagens que hoje filtram projeto
direto por `ownerId` (sem passar pelo gate central) precisam de ajuste
separado. Uma UI nova em `/projects` (reaproveitando o padrão já existente
de "abrir modal de configuração a partir do card do projeto", igual ao botão
Bling/Olist) deixa o dono/admin gerenciar quem tem acesso.

**Tech Stack:** Next.js App Router (route handlers + server/client
components), Prisma/Postgres, TypeScript, Vitest.

## Global Constraints

- Nível de acesso do colaborador é **igual ao dono** — sem nível restrito
  (view-only) nesta leva. Isso é automático em toda rota que já usa
  `ensureProjectAccess` (produtos, precificação, export, arquivar, mover pra
  lixeira, excluir definitivamente, renomear) — é a consequência esperada
  da arquitetura, não um bug.
- Só **dono do projeto ou admin** adiciona/remove colaborador — um
  colaborador comum não gerencia outros colaboradores.
- **Sem fluxo de convite/aceite** — acesso vale na hora que é adicionado.
- Só operador (`role === "operador"`) pode ser colaborador — nunca cliente,
  nunca admin (admin já vê tudo, não faz sentido "convidar" um admin).
- Banco de dados é o **mesmo em dev e produção** neste projeto (não existe
  banco de dev separado, ver `CLAUDE.md`) — a migration deste plano roda
  contra o banco compartilhado real.
- Sem teste de componente `.tsx` dedicado (sem infraestrutura de teste de
  componente React no repo, decisão já confirmada em specs/plans
  anteriores) — cobertura via `tsc --noEmit` e checagem manual/leitura.
- pt-BR em toda UI, mensagem de erro e comentário de código.
- Rotas de API sempre devolvem `NextResponse.json({ ok: boolean, ...,
  error?: string })` com status HTTP condizente (401/403/404/400).

---

### Task 1: Schema — model `ProjectCollaborator` + migration

**Files:**
- Modify: `prisma/schema.prisma`
- Migration gerada: `prisma/migrations/<timestamp>_add_project_collaborator/`

**Interfaces:**
- Consumes: nada novo.
- Produces: `prisma.projectCollaborator` — model com campos `id, projectId,
  userId, addedByUserId, addedAt`, `@@unique([projectId, userId])`. Usado
  pelas Tasks 2, 3 e 4.

- [ ] **Step 1: Adicionar o model ao schema**

Em `prisma/schema.prisma`, o model `Project` atual é:

```prisma
model Project {
  id            String        @id @default(cuid())
  name          String
  description   String?
  ownerId       String
  // Tag/grupo de tags usada na exportacao pro Bling (coluna "Grupo de Tags/Tags"
  // do CSV, formato "Grupo: <tag>"). Vazio = padrao "Truth Commerce".
  blingTag      String?
  // ERP de destino do projeto (escolhido na criacao, imutavel). "bling" | "olist".
  // Define aba, painel de conexao, botao de export e teto de peso das imagens.
  erp           String        @default("bling")
  archivedAt    DateTime?
  deletedAt     DateTime?     // soft-delete (lixeira): some das listas mas produtos ficam, da pra restaurar
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  owner         User          @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  products      ProductReview[]
  pricingRuns   PricingRun[]
  importBatches ImportBatch[]
  exportRecords ExportRecord[]
  blingApp      ProjectBlingApp?
  olistApp      ProjectOlistApp?
  marketplaceConfigs       ProjectMarketplaceConfig[]
  marketplacePriceApprovals MarketplacePriceApproval[]
  blingPricePushBatches     BlingPricePushBatch[]
}
```

Troque pelo mesmo model com uma relação nova (`collaborators`) e o model
`ProjectCollaborator` logo depois:

```prisma
model Project {
  id            String        @id @default(cuid())
  name          String
  description   String?
  ownerId       String
  // Tag/grupo de tags usada na exportacao pro Bling (coluna "Grupo de Tags/Tags"
  // do CSV, formato "Grupo: <tag>"). Vazio = padrao "Truth Commerce".
  blingTag      String?
  // ERP de destino do projeto (escolhido na criacao, imutavel). "bling" | "olist".
  // Define aba, painel de conexao, botao de export e teto de peso das imagens.
  erp           String        @default("bling")
  archivedAt    DateTime?
  deletedAt     DateTime?     // soft-delete (lixeira): some das listas mas produtos ficam, da pra restaurar
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  owner         User          @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  products      ProductReview[]
  pricingRuns   PricingRun[]
  importBatches ImportBatch[]
  exportRecords ExportRecord[]
  blingApp      ProjectBlingApp?
  olistApp      ProjectOlistApp?
  marketplaceConfigs       ProjectMarketplaceConfig[]
  marketplacePriceApprovals MarketplacePriceApproval[]
  blingPricePushBatches     BlingPricePushBatch[]
  collaborators             ProjectCollaborator[]
}

// Colaborador com acesso igual ao dono a um projeto (compartilhamento entre
// operadores internos). Diferente das tabelas ledger (CreditConsumption/
// PaidImageLog/AuditLog): isto e estado vivo, nao historico - FK com cascade
// e o comportamento certo (colaboracao some se o projeto ou o usuario forem
// apagados, nao precisa sobreviver a isso). addedByUserId fica String solta
// (sem FK) so pra exibir "adicionado por" - detalhe de UI, nao auditoria.
model ProjectCollaborator {
  id            String   @id @default(cuid())
  projectId     String
  userId        String
  addedByUserId String
  addedAt       DateTime @default(now())
  project       Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([projectId, userId])
  @@index([userId])
}
```

Agora, o model `User` atual é:

```prisma
model User {
  id            String        @id @default(cuid())
  email         String        @unique
  name          String?
  passwordHash  String
  role          String        @default("operador") // admin | operador | cliente
  clientAccountId String?
  clientAccount   ClientAccount? @relation(fields: [clientAccountId], references: [id], onDelete: SetNull)
  theme         String?       // preferencia de tema: "dark" | "light" | null
  createdAt     DateTime      @default(now())
  projects      Project[]
  importBatches ImportBatch[]
  exportRecords ExportRecord[]
  marketplacePriceApprovals MarketplacePriceApproval[] @relation("MarketplacePriceApprovalApprover")
  blingPricePushBatches     BlingPricePushBatch[]       @relation("BlingPricePushBatchRequestedBy")
  teamId        String?
  team          Team?         @relation(fields: [teamId], references: [id], onDelete: SetNull)
}
```

Troque pelo mesmo model com uma relação nova (`projectCollaborations`):

```prisma
model User {
  id            String        @id @default(cuid())
  email         String        @unique
  name          String?
  passwordHash  String
  role          String        @default("operador") // admin | operador | cliente
  clientAccountId String?
  clientAccount   ClientAccount? @relation(fields: [clientAccountId], references: [id], onDelete: SetNull)
  theme         String?       // preferencia de tema: "dark" | "light" | null
  createdAt     DateTime      @default(now())
  projects      Project[]
  importBatches ImportBatch[]
  exportRecords ExportRecord[]
  marketplacePriceApprovals MarketplacePriceApproval[] @relation("MarketplacePriceApprovalApprover")
  blingPricePushBatches     BlingPricePushBatch[]       @relation("BlingPricePushBatchRequestedBy")
  teamId        String?
  team          Team?         @relation(fields: [teamId], references: [id], onDelete: SetNull)
  projectCollaborations     ProjectCollaborator[]
}
```

- [ ] **Step 2: Gerar e aplicar a migration**

Run: `npx prisma migrate dev --name add_project_collaborator`
Expected: cria `prisma/migrations/<timestamp>_add_project_collaborator/migration.sql`
com `CREATE TABLE "ProjectCollaborator" (...)` + índice único
`(projectId, userId)` + índice em `userId`, aplica no banco (mesmo banco de
dev/produção deste projeto — ver Global Constraints), roda `prisma generate`
automaticamente (client atualizado com `prisma.projectCollaborator`).

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): model ProjectCollaborator pra compartilhamento de projeto"
```

---

### Task 2: `ensureProjectAccess` + `canManageCollaborators` (`lib/project-context.ts`)

**Files:**
- Modify: `lib/project-context.ts`
- Modify: `tests/project-access.test.ts`

**Interfaces:**
- Consumes: `prisma.projectCollaborator` (Task 1).
- Produces:
  - `ensureProjectAccess(user: SessionUser, project: Pick<Project, "id" |
    "ownerId">): Promise<boolean>` — assinatura muda (ganha `id` no tipo do
    `project`, antes só pedia `ownerId`). Usado por ~130 call sites
    existentes (não precisam de mudança — todos já passam o objeto `Project`
    inteiro, que já tem `id`) e pelas Tasks 3 e 4.
  - `canManageCollaborators(user: SessionUser, project: Pick<Project,
    "ownerId">): boolean` — síncrona, nova. Usada pela Task 4.

- [ ] **Step 1: Atualizar o teste que já existe pra nova assinatura + comportamento**

`tests/project-access.test.ts` hoje passa `{ ownerId: "u2" }` em todo lugar
(sem `id`) e não cobre colaborador. Substitua o arquivo inteiro por:

```ts
import { it, expect, vi, beforeEach } from "vitest";

const { userFindUnique, collaboratorFindUnique } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  collaboratorFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: userFindUnique }, projectCollaborator: { findUnique: collaboratorFindUnique } }
}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
import { canManageCollaborators, ensureProjectAccess } from "@/lib/project-context";
import type { SessionUser } from "@/lib/session";

beforeEach(() => { vi.clearAllMocks(); });

const user = (over: Partial<SessionUser> = {}): SessionUser => ({
  id: "u1", email: "u@x.com", name: null, role: "operador", theme: null, clientAccountId: null, ...over,
});

it("admin acessa qualquer projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "admin" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("dono acessa o proprio projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u1" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("operador sem ser dono/admin/colaborador nao acessa projeto alheio", async () => {
  collaboratorFindUnique.mockResolvedValue(null);
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
  expect(collaboratorFindUnique).toHaveBeenCalledWith({
    where: { projectId_userId: { projectId: "p1", userId: "u1" } }
  });
});

it("colaborador acessa o projeto compartilhado com ele", async () => {
  collaboratorFindUnique.mockResolvedValue({ id: "c1", projectId: "p1", userId: "u1", addedByUserId: "u2", addedAt: new Date() });
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
});

it("cliente acessa projeto de OUTRO usuario da MESMA conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc1" }); // conta do dono do projeto
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).toHaveBeenCalledWith({ where: { id: "u2" }, select: { clientAccountId: true } });
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("cliente NAO acessa projeto de usuario de outra conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc2" });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente cujo dono do projeto nao tem conta (dono interno) nao acessa", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: null });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente sem clientAccountId nao ganha acesso extra nem consulta o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "cliente" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("dono do projeto nao existe mais no banco -> cliente sem acesso", async () => {
  userFindUnique.mockResolvedValue(null);
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("canManageCollaborators: admin pode gerenciar qualquer projeto", () => {
  expect(canManageCollaborators(user({ role: "admin" }), { ownerId: "u2" })).toBe(true);
});

it("canManageCollaborators: dono pode gerenciar o proprio projeto", () => {
  expect(canManageCollaborators(user(), { ownerId: "u1" })).toBe(true);
});

it("canManageCollaborators: colaborador comum NAO pode gerenciar (so dono/admin)", () => {
  expect(canManageCollaborators(user(), { ownerId: "u2" })).toBe(false);
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/project-access.test.ts`
Expected: FAIL — `canManageCollaborators` não existe ainda, e a assinatura
atual de `ensureProjectAccess` não aceita `id` nem consulta
`projectCollaborator`.

- [ ] **Step 3: Implementar**

Em `lib/project-context.ts`, a função atual é:

```ts
export async function ensureProjectAccess(
  user: SessionUser,
  project: Pick<Project, "ownerId">
): Promise<boolean> {
  if (isAdmin(user) || project.ownerId === user.id) return true;
  if (user.role === "cliente" && user.clientAccountId) {
    const owner = await prisma.user.findUnique({
      where: { id: project.ownerId },
      select: { clientAccountId: true }
    });
    return owner?.clientAccountId === user.clientAccountId;
  }
  return false;
}
```

Troque por:

```ts
export async function ensureProjectAccess(
  user: SessionUser,
  project: Pick<Project, "id" | "ownerId">
): Promise<boolean> {
  if (isAdmin(user) || project.ownerId === user.id) return true;
  if (user.role === "cliente" && user.clientAccountId) {
    const owner = await prisma.user.findUnique({
      where: { id: project.ownerId },
      select: { clientAccountId: true }
    });
    return owner?.clientAccountId === user.clientAccountId;
  }
  const collaboration = await prisma.projectCollaborator.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: user.id } }
  });
  return Boolean(collaboration);
}

// Quem pode adicionar/remover colaborador de um projeto - so dono ou admin,
// nunca um colaborador comum (colaborador tem acesso igual ao dono pra USAR
// o projeto, mas nao pra gerenciar quem mais entra).
export function canManageCollaborators(user: SessionUser, project: Pick<Project, "ownerId">): boolean {
  return isAdmin(user) || project.ownerId === user.id;
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/project-access.test.ts`
Expected: 12 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros — confirma que todos os ~130 call sites de
`ensureProjectAccess` já passam um objeto `Project` com `id` (a maioria
busca o projeto inteiro via `findUnique`/`include`). Se algum call site
quebrar aqui, é sinal de um lugar que passava um objeto parcial sem `id` -
ajuste esse call site pra passar o projeto completo (não afrouxe o tipo de
volta pra `Pick<Project, "ownerId">`).

- [ ] **Step 6: Commit**

```bash
git add lib/project-context.ts tests/project-access.test.ts
git commit -m "feat(projects): colaborador ganha acesso via ensureProjectAccess"
```

---

### Task 3: Listagens de `/projects` incluem projetos compartilhados

**Files:**
- Modify: `app/projects/page.tsx`
- Modify: `app/api/projects/route.ts`
- Test: `tests/api-projects-route.test.ts` (novo)

**Interfaces:**
- Consumes: `prisma.projectCollaborator` (Task 1).
- Produces: nada consumido por outra task desta leva.

**Nota de investigação**: a spec original apontava um terceiro lugar,
`app/usage/page.tsx:76`, como precisando do mesmo ajuste. Não precisa — essa
página já tem `if (!isAdmin(user)) redirect("/dashboard");` logo no início
(`app/usage/page.tsx:55`), então o `isAdmin(user) ||
i.productReview.project?.ownerId === user.id` mais abaixo é código morto na
parte `ownerId` (quem chega ali já é sempre admin). Não mexer nesse arquivo
nesta task.

- [ ] **Step 1: Escrever o teste que falha pra rota de API**

Crie `tests/api-projects-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));

const { projectFindMany } = vi.hoisted(() => ({ projectFindMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findMany: projectFindMany } } }));

import { GET } from "@/app/api/projects/route";
import { getSessionUser } from "@/lib/session";

const operator = { id: "user-1", email: "user@example.com", role: "operador" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(operator as never);
  projectFindMany.mockResolvedValue([]);
});

describe("GET /api/projects", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
  });

  it("operador: filtra por dono OU colaborador, nunca todos", async () => {
    await GET();
    expect(projectFindMany).toHaveBeenCalledWith({
      where: {
        OR: [{ ownerId: "user-1" }, { collaborators: { some: { userId: "user-1" } } }],
        deletedAt: null
      },
      orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
      include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
    });
  });

  it("admin: sem filtro de dono/colaborador, ve todos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...operator, role: "admin" } as never);
    await GET();
    expect(projectFindMany).toHaveBeenCalledWith({
      where: { deletedAt: null },
      orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
      include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
    });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/api-projects-route.test.ts`
Expected: FAIL — a query hoje ainda usa `{ ownerId: user.id }` sem `OR`.

- [ ] **Step 3: Implementar a mudança na rota**

Em `app/api/projects/route.ts`, a linha:

```ts
  const projects = await prisma.project.findMany({
    where: { ...(isAdmin(user) ? {} : { ownerId: user.id }), deletedAt: null },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
    include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
  });
```

vira:

```ts
  const projects = await prisma.project.findMany({
    where: {
      ...(isAdmin(user) ? {} : { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }] }),
      deletedAt: null
    },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
    include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
  });
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/api-projects-route.test.ts`
Expected: 3 testes passam.

- [ ] **Step 5: Aplicar a mesma mudança em `app/projects/page.tsx`**

A linha:

```ts
  const scope = isAdmin(user) ? {} : { ownerId: user.id };
```

vira:

```ts
  const scope = isAdmin(user)
    ? {}
    : { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }] };
```

(o resto do arquivo já usa `scope` do mesmo jeito nas duas queries
`prisma.project.findMany` que seguem — não precisa mudar mais nada ali.)

- [ ] **Step 6: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 7: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 8: Commit**

```bash
git add app/projects/page.tsx app/api/projects/route.ts tests/api-projects-route.test.ts
git commit -m "feat(projects): lista de projetos inclui os compartilhados via colaboracao"
```

---

### Task 4: Rotas de gerenciamento de colaboradores

**Files:**
- Create: `app/api/projects/[id]/collaborators/route.ts`
- Create: `app/api/projects/[id]/collaborators/[userId]/route.ts`
- Test: `tests/project-collaborators-route.test.ts`
- Test: `tests/project-collaborators-delete-route.test.ts`

**Interfaces:**
- Consumes: `canManageCollaborators` (Task 2), `prisma.projectCollaborator`,
  `prisma.user`, `prisma.project` (Task 1).
- Produces:
  - `GET /api/projects/[id]/collaborators` → `{ ok: true, collaborators:
    Array<{ userId: string; name: string | null; email: string; addedAt:
    string }>, addable: Array<{ userId: string; name: string | null; email:
    string }> }`.
  - `POST /api/projects/[id]/collaborators` body `{ userId: string }` →
    `{ ok: true }`.
  - `DELETE /api/projects/[id]/collaborators/[userId]` → `{ ok: true }`.
  - Usadas pela Task 5 (`ShareProjectPanel`).

- [ ] **Step 1: Escrever os testes que falham (GET + POST)**

Crie `tests/project-collaborators-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));

const { projectFindUnique, collaboratorFindMany, userFindMany, userFindUnique, collaboratorUpsert } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  collaboratorFindMany: vi.fn(),
  userFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  collaboratorUpsert: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectCollaborator: { findMany: collaboratorFindMany, upsert: collaboratorUpsert },
    user: { findMany: userFindMany, findUnique: userFindUnique }
  }
}));

import { GET, POST } from "@/app/api/projects/[id]/collaborators/route";
import { getSessionUser } from "@/lib/session";

const owner = { id: "owner-1", email: "owner@x.com", role: "operador" };
const project = { id: "project-1", ownerId: "owner-1", name: "Projeto X" };
const params = { params: Promise.resolve({ id: "project-1" }) };

function postRequest(body: unknown) {
  return new Request("http://localhost/api/projects/project-1/collaborators", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindUnique.mockReset();
  collaboratorFindMany.mockReset();
  userFindMany.mockReset();
  userFindUnique.mockReset();
  collaboratorUpsert.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(owner as never);
  projectFindUnique.mockResolvedValue(project);
});

describe("GET /api/projects/[id]/collaborators", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(401);
  });

  it("projeto nao encontrado -> 404", async () => {
    projectFindUnique.mockResolvedValue(null);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(404);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(403);
  });

  it("dono: retorna colaboradores atuais e usuarios elegiveis, excluindo dono/ja-colaborador", async () => {
    collaboratorFindMany.mockResolvedValue([
      { userId: "collab-1", addedAt: new Date("2026-08-14T10:00:00.000Z"), user: { id: "collab-1", name: "Colega", email: "colega@x.com" } }
    ]);
    userFindMany.mockResolvedValue([{ id: "collab-2", name: null, email: "outro@x.com" }]);

    const response = await GET(new Request("http://localhost"), params);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.collaborators).toEqual([
      { userId: "collab-1", name: "Colega", email: "colega@x.com", addedAt: "2026-08-14T10:00:00.000Z" }
    ]);
    expect(payload.addable).toEqual([{ userId: "collab-2", name: null, email: "outro@x.com" }]);
    expect(userFindMany).toHaveBeenCalledWith({
      where: { role: "operador", id: { notIn: ["owner-1", "collab-1"] } },
      select: { id: true, name: true, email: true },
      orderBy: { email: "asc" }
    });
  });
});

describe("POST /api/projects/[id]/collaborators", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(401);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(403);
  });

  it("sem userId -> 400", async () => {
    const response = await POST(postRequest({}), params);
    expect(response.status).toBe(400);
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("tentar adicionar o proprio dono -> 400", async () => {
    const response = await POST(postRequest({ userId: "owner-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo nao existe -> 400", async () => {
    userFindUnique.mockResolvedValue(null);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo e cliente -> 400", async () => {
    userFindUnique.mockResolvedValue({ id: "cli-1", role: "cliente" });
    const response = await POST(postRequest({ userId: "cli-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo e admin -> 400", async () => {
    userFindUnique.mockResolvedValue({ id: "adm-1", role: "admin" });
    const response = await POST(postRequest({ userId: "adm-1" }), params);
    expect(response.status).toBe(400);
  });

  it("operador valido -> cria colaboracao (upsert idempotente)", async () => {
    userFindUnique.mockResolvedValue({ id: "collab-1", role: "operador" });
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(collaboratorUpsert).toHaveBeenCalledWith({
      where: { projectId_userId: { projectId: "project-1", userId: "collab-1" } },
      create: { projectId: "project-1", userId: "collab-1", addedByUserId: "owner-1" },
      update: {}
    });
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/project-collaborators-route.test.ts`
Expected: FAIL — `app/api/projects/[id]/collaborators/route.ts` ainda não
existe.

- [ ] **Step 3: Implementar `app/api/projects/[id]/collaborators/route.ts`**

```ts
import { NextResponse } from "next/server";
import { canManageCollaborators } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Lista colaboradores atuais de um projeto + usuarios elegiveis pra
// adicionar (role "operador", exclui dono e quem ja colabora). Admin ja tem
// acesso a tudo, entao nunca aparece na lista de elegiveis (nao faz sentido
// "convidar" quem ja acessa por privilegio).
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  const rows = await prisma.projectCollaborator.findMany({
    where: { projectId: id },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { addedAt: "asc" }
  });
  const collaboratorIds = rows.map((row) => row.userId);

  const addableUsers = await prisma.user.findMany({
    where: { role: "operador", id: { notIn: [project.ownerId, ...collaboratorIds] } },
    select: { id: true, name: true, email: true },
    orderBy: { email: "asc" }
  });
  // Prisma devolve `id` (chave do User) - mapeia pra `userId` pra bater com
  // o mesmo nome de campo usado em `collaborators` (o painel consome os dois
  // arrays com a mesma chave).
  const addable = addableUsers.map((u) => ({ userId: u.id, name: u.name, email: u.email }));

  return NextResponse.json({
    ok: true,
    collaborators: rows.map((row) => ({
      userId: row.userId,
      name: row.user.name,
      email: row.user.email,
      addedAt: row.addedAt.toISOString()
    })),
    addable
  });
}

// Adiciona um operador como colaborador (acesso igual ao dono). Idempotente
// via upsert - adicionar quem ja e colaborador nao quebra.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const userId = String(body.userId ?? "").trim();
  if (!userId) return NextResponse.json({ ok: false, error: "Informe o usuario." }, { status: 400 });
  if (userId === project.ownerId) {
    return NextResponse.json({ ok: false, error: "O dono ja tem acesso ao proprio projeto." }, { status: 400 });
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target || target.role !== "operador") {
    return NextResponse.json({ ok: false, error: "Usuario invalido para colaboracao." }, { status: 400 });
  }

  await prisma.projectCollaborator.upsert({
    where: { projectId_userId: { projectId: id, userId } },
    create: { projectId: id, userId, addedByUserId: user.id },
    update: {}
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/project-collaborators-route.test.ts`
Expected: 12 testes passam.

- [ ] **Step 5: Escrever o teste que falha (DELETE)**

Crie `tests/project-collaborators-delete-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));

const { projectFindUnique, collaboratorDeleteMany } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  collaboratorDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique }, projectCollaborator: { deleteMany: collaboratorDeleteMany } }
}));

import { DELETE } from "@/app/api/projects/[id]/collaborators/[userId]/route";
import { getSessionUser } from "@/lib/session";

const owner = { id: "owner-1", email: "owner@x.com", role: "operador" };
const project = { id: "project-1", ownerId: "owner-1", name: "Projeto X" };
const params = { params: Promise.resolve({ id: "project-1", userId: "collab-1" }) };

function request() {
  return new Request("http://localhost/api/projects/project-1/collaborators/collab-1", { method: "DELETE" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindUnique.mockReset();
  collaboratorDeleteMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(owner as never);
  projectFindUnique.mockResolvedValue(project);
  collaboratorDeleteMany.mockResolvedValue({ count: 1 });
});

describe("DELETE /api/projects/[id]/collaborators/[userId]", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(401);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(403);
  });

  it("dono remove colaborador -> ok, deleteMany por projeto+usuario", async () => {
    const response = await DELETE(request(), params);
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(collaboratorDeleteMany).toHaveBeenCalledWith({ where: { projectId: "project-1", userId: "collab-1" } });
  });

  it("remover quem nao e colaborador nao da erro (idempotente)", async () => {
    collaboratorDeleteMany.mockResolvedValue({ count: 0 });
    const response = await DELETE(request(), params);
    expect(response.status).toBe(200);
  });
});
```

- [ ] **Step 6: Rodar e confirmar que falha**

Run: `npx vitest run tests/project-collaborators-delete-route.test.ts`
Expected: FAIL — `app/api/projects/[id]/collaborators/[userId]/route.ts`
ainda não existe.

- [ ] **Step 7: Implementar `app/api/projects/[id]/collaborators/[userId]/route.ts`**

```ts
import { NextResponse } from "next/server";
import { canManageCollaborators } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Remove um colaborador. Idempotente (deleteMany nunca erra por 0 linhas).
export async function DELETE(request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  await prisma.projectCollaborator.deleteMany({ where: { projectId: id, userId } });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 8: Rodar e confirmar que passam**

Run: `npx vitest run tests/project-collaborators-delete-route.test.ts`
Expected: 4 testes passam.

- [ ] **Step 9: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 10: Commit**

```bash
git add app/api/projects/[id]/collaborators tests/project-collaborators-route.test.ts tests/project-collaborators-delete-route.test.ts
git commit -m "feat(projects): rotas de gerenciamento de colaboradores"
```

---

### Task 5: UI — compartilhar projeto em `/projects`

**Files:**
- Create: `components/ShareProjectPanel.tsx`
- Modify: `components/ProjectsBoard.tsx`
- Modify: `app/projects/page.tsx`

**Interfaces:**
- Consumes: `GET/POST /api/projects/[id]/collaborators`, `DELETE
  /api/projects/[id]/collaborators/[userId]` (Task 4).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado nesta task (ver Global Constraints) —
verificação por `tsc --noEmit` e checagem manual no navegador (Task 7).

- [ ] **Step 1: Criar `components/ShareProjectPanel.tsx`**

Mesmo padrão de `BlingProjectPanel.tsx`/`OlistProjectPanel.tsx`: recebe
`projectId`, busca o próprio estado via `useEffect`, é renderizado dentro de
um overlay de modal que o componente pai controla.

```tsx
"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2, UserPlus, Users } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Select } from "@/components/ui";

type Collaborator = { userId: string; name: string | null; email: string; addedAt: string };
type Addable = { userId: string; name: string | null; email: string };

export function ShareProjectPanel({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [addable, setAddable] = useState<Addable[]>([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao carregar colaboradores.");
      setCollaborators(data.collaborators);
      setAddable(data.addable);
      setSelected(data.addable[0]?.userId ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar colaboradores.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function addCollaborator() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: selected })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao adicionar colaborador.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao adicionar colaborador.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCollaborator(userId: string, label: string) {
    if (!window.confirm(`Remover "${label}" do projeto "${projectName}"? A pessoa perde o acesso na hora.`)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators/${userId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Falha ao remover colaborador.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover colaborador.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Users size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Compartilhar "{projectName}"</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Colaborador tem acesso igual ao dono - produtos, precificação, exportação, tudo.
      </p>

      {loading ? (
        <Loader2 size={18} className="animate-spin" style={{ color: "var(--muted)" }} />
      ) : (
        <>
          {collaborators.length === 0 ? (
            <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>Nenhum colaborador ainda.</p>
          ) : (
            <ul className="mb-4 space-y-2">
              {collaborators.map((c) => (
                <li key={c.userId} className="flex items-center justify-between gap-2 text-sm">
                  <span style={{ color: "var(--ink)" }}>{c.name || c.email}</span>
                  <Button
                    variant="ghost"
                    className="px-2 py-1"
                    style={{ color: "var(--danger)" }}
                    onClick={() => removeCollaborator(c.userId, c.name || c.email)}
                    disabled={busy}
                  >
                    <Trash2 size={14} /> Remover
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {addable.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum operador disponível pra adicionar.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selected} onChange={(e) => setSelected(e.target.value)} className="max-w-xs">
                {addable.map((a) => (
                  <option key={a.userId} value={a.userId}>{a.name || a.email}</option>
                ))}
              </Select>
              <Button onClick={addCollaborator} disabled={busy || !selected}>
                <UserPlus size={15} /> Adicionar
              </Button>
            </div>
          )}
        </>
      )}
      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
```

- [ ] **Step 2: Wire no `ProjectsBoard.tsx`**

O tipo `ProjectCard` atual é:

```ts
type ProjectCard = {
  id: string;
  erp: "bling" | "olist";
  name: string;
  description: string | null;
  ownerLabel: string;
  archived: boolean;
  deleted: boolean;
  updatedAt: string;
  total: number;
  pending: number;
  generated: number;
  prohibited: number;
};
```

Ganha `isOwner`:

```ts
type ProjectCard = {
  id: string;
  erp: "bling" | "olist";
  name: string;
  description: string | null;
  ownerLabel: string;
  isOwner: boolean;
  archived: boolean;
  deleted: boolean;
  updatedAt: string;
  total: number;
  pending: number;
  generated: number;
  prohibited: number;
};
```

A assinatura do componente:

```ts
export function ProjectsBoard({
  cards,
  trash,
  currentProjectId,
  showOwner
}: {
  cards: ProjectCard[];
  trash: ProjectCard[];
  currentProjectId: string;
  showOwner: boolean;
}) {
```

vira (novo prop `viewerIsAdmin`):

```ts
export function ProjectsBoard({
  cards,
  trash,
  currentProjectId,
  showOwner,
  viewerIsAdmin
}: {
  cards: ProjectCard[];
  trash: ProjectCard[];
  currentProjectId: string;
  showOwner: boolean;
  viewerIsAdmin: boolean;
}) {
```

Adicione o import do painel novo e o ícone `Share2`, e o state do card
selecionado pra compartilhar, junto dos outros states no topo do
componente (perto de `const [connCard, setConnCard] = useState<ProjectCard | null>(null);`):

```ts
import { ShareProjectPanel } from "@/components/ShareProjectPanel";
```

```ts
const [shareCard, setShareCard] = useState<ProjectCard | null>(null);
```

(adicione `Share2` à lista de ícones já importada de `lucide-react` no topo
do arquivo, em ordem alfabética entre `History` e `Plug`.)

A linha do rótulo de dono no card principal:

```tsx
{showOwner && <p className="mt-1.5 text-xs" style={{ color: "var(--muted)" }}>Dono: {card.ownerLabel}</p>}
```

vira:

```tsx
{showOwner && (
  <p className="mt-1.5 text-xs" style={{ color: "var(--muted)" }}>
    {card.isOwner || viewerIsAdmin ? `Dono: ${card.ownerLabel}` : `Compartilhado por: ${card.ownerLabel}`}
  </p>
)}
```

Mesma troca na linha equivalente da seção de lixeira:

```tsx
{showOwner && <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>Dono: {card.ownerLabel}</p>}
```

vira:

```tsx
{showOwner && (
  <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
    {card.isOwner || viewerIsAdmin ? `Dono: ${card.ownerLabel}` : `Compartilhado por: ${card.ownerLabel}`}
  </p>
)}
```

No grupo de botões de ação do card principal (onde está o botão
"Configurar Bling/Olist"), adicione o botão "Compartilhar" logo depois,
visível só pra dono/admin:

```tsx
<Button variant="ghost" className="px-3" onClick={() => setConnCard(card)} title={`Configurar o ${card.erp === "olist" ? "Olist" : "Bling"} deste projeto`}>
  <Plug size={15} /> {card.erp === "olist" ? "Olist" : "Bling"}
</Button>
```

vira (linha nova logo abaixo):

```tsx
<Button variant="ghost" className="px-3" onClick={() => setConnCard(card)} title={`Configurar o ${card.erp === "olist" ? "Olist" : "Bling"} deste projeto`}>
  <Plug size={15} /> {card.erp === "olist" ? "Olist" : "Bling"}
</Button>
{(card.isOwner || viewerIsAdmin) && (
  <Button variant="ghost" className="px-3" onClick={() => setShareCard(card)} title="Gerenciar quem tem acesso a este projeto">
    <Share2 size={15} /> Compartilhar
  </Button>
)}
```

No fim do arquivo, o overlay de `connCard` existente:

```tsx
      {connCard && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8"
          style={{ background: "var(--overlay)" }}
          onClick={() => setConnCard(null)}
        >
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setConnCard(null)}
                className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border shadow"
                style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            {connCard.erp === "olist"
              ? <OlistProjectPanel projectId={connCard.id} />
              : <BlingProjectPanel projectId={connCard.id} />}
          </div>
        </div>
      )}
    </div>
  );
}
```

Ganha um segundo overlay igual, pra `shareCard`, logo depois:

```tsx
      {connCard && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8"
          style={{ background: "var(--overlay)" }}
          onClick={() => setConnCard(null)}
        >
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setConnCard(null)}
                className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border shadow"
                style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            {connCard.erp === "olist"
              ? <OlistProjectPanel projectId={connCard.id} />
              : <BlingProjectPanel projectId={connCard.id} />}
          </div>
        </div>
      )}

      {shareCard && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8"
          style={{ background: "var(--overlay)" }}
          onClick={() => setShareCard(null)}
        >
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShareCard(null)}
                className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border shadow"
                style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <ShareProjectPanel projectId={shareCard.id} projectName={shareCard.name} />
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Atualizar `app/projects/page.tsx`**

A função `toCard` atual:

```ts
  const toCard = (project: (typeof allProjects)[number]) => {
    const byStatus = Object.fromEntries(
      counts.filter((item) => item.projectId === project.id).map((item) => [item.status, item._count._all])
    );
    const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);
    return {
      id: project.id,
      erp: project.erp as "bling" | "olist",
      name: project.name,
      description: project.description,
      ownerLabel: project.owner.name || project.owner.email,
      archived: Boolean(project.archivedAt),
      deleted: Boolean(project.deletedAt),
      updatedAt: project.updatedAt.toISOString(),
      total,
      pending: byStatus.pending_review ?? 0,
      generated: (byStatus.ai_generated ?? 0) + (byStatus.ai_approved ?? 0),
      prohibited: byStatus.prohibited ?? 0
    };
  };
```

vira (ganha `isOwner`):

```ts
  const toCard = (project: (typeof allProjects)[number]) => {
    const byStatus = Object.fromEntries(
      counts.filter((item) => item.projectId === project.id).map((item) => [item.status, item._count._all])
    );
    const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);
    return {
      id: project.id,
      erp: project.erp as "bling" | "olist",
      name: project.name,
      description: project.description,
      ownerLabel: project.owner.name || project.owner.email,
      isOwner: project.ownerId === user.id,
      archived: Boolean(project.archivedAt),
      deleted: Boolean(project.deletedAt),
      updatedAt: project.updatedAt.toISOString(),
      total,
      pending: byStatus.pending_review ?? 0,
      generated: (byStatus.ai_generated ?? 0) + (byStatus.ai_approved ?? 0),
      prohibited: byStatus.prohibited ?? 0
    };
  };
```

E a chamada do componente:

```tsx
      <ProjectsBoard
        cards={projects.map(toCard)}
        trash={trashed.map(toCard)}
        currentProjectId={currentProjectId}
        showOwner={isAdmin(user)}
      />
```

vira (mostra o rótulo de dono/compartilhado pra qualquer não-cliente, já que
operador agora também pode ver projeto de outra pessoa):

```tsx
      <ProjectsBoard
        cards={projects.map(toCard)}
        trash={trashed.map(toCard)}
        currentProjectId={currentProjectId}
        showOwner={!isCliente(user)}
        viewerIsAdmin={isAdmin(user)}
      />
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 6: Commit**

```bash
git add components/ShareProjectPanel.tsx components/ProjectsBoard.tsx app/projects/page.tsx
git commit -m "feat(projects): UI de compartilhar projeto entre operadores"
```

---

### Task 6: Entrada em "Novidades" + verificação final

**Files:**
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: nada consumido por outra task — é a última.

- [ ] **Step 1: Adicionar a entrada no topo de `PATCH_NOTES`**

Em `lib/patch-notes.ts`, adicione no início do array:

```ts
  {
    date: "2026-08-14",
    title: "Compartilhar projeto com outro operador",
    description:
      "O dono de um projeto (ou um admin) agora pode dar acesso completo a outro operador da equipe direto na tela de Projetos (botão \"Compartilhar\" no card) — sem precisar dividir login nem pedir pro admin entrar. O colaborador tem acesso igual ao dono: produtos, precificação, exportação, tudo."
  },
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam — citar a contagem final de
arquivos/testes (convenção do `HANDOFF.md`).

- [ ] **Step 4: Checagem manual no navegador**

Com `npm run dev` rodando: como dono de um projeto (conta operador), abrir
`/projects`, clicar "Compartilhar" num card, adicionar um segundo usuário
operador da lista, confirmar que ele aparece na lista de colaboradores.
Logar com a conta desse colaborador e confirmar que o projeto aparece na
lista dele com "Compartilhado por: {dono}", que ele consegue abrir e
trabalhar nele normalmente (produtos, etc.). Voltar pra conta dona e remover
o colaborador; confirmar (relogando como o ex-colaborador) que o projeto
sumiu da lista dele e as rotas de produto desse projeto voltam a dar acesso
negado. Confirmar que uma conta cliente não vê o botão "Compartilhar" nem o
rótulo de dono/compartilhado.

**Atenção**: essa checagem roda contra o banco compartilhado real deste
projeto (sem banco de dev separado, ver Global Constraints). Usar contas e
projeto de teste, e desfazer (remover colaboração, apagar projeto de teste)
ao final — mesmo cuidado já usado em sessões anteriores deste repo com
Playwright contra produção (ver `HANDOFF.md`).

- [ ] **Step 5: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs(patch-notes): compartilhamento de projeto entre operadores"
```

---
