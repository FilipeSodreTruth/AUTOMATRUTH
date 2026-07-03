# Times com chaves OpenAI próprias (worker multi-lane) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o worker de cards pagos rodar uma lane independente por time (cada time = uma conta OpenAI com chave própria via env do servidor), roteando cada produto para a chave do time do seu dono, para multiplicar o throughput (5 times = ~25 img/min).

**Architecture:** Novo model `Team` (nome + `keyEnvVar` + `active`) e `User.teamId`. O `runCycle` do worker particiona os produtos elegíveis por time do dono (`planTeamLanes`, pura), resolve a chave de cada time via `process.env[keyEnvVar]`, e roda uma lane por time em paralelo (`Promise.all`), cada lane com seu `createRateLimiter` + `interleaveByOwner` + `runPool` já existentes. Uma tela de admin cria/edita times e atribui usuários. Produto de dono sem time (ou de time inativo) não é gerado, só contado no log.

**Tech Stack:** Next.js (App Router) + Prisma 5 (PostgreSQL/Neon) + Vitest 2. Worker em `tsx`. Sem novas dependências.

## Global Constraints

- Chaves pagas ficam **só no servidor** (env do EasyPanel). **Nunca** no banco, no repo, nem em máquina de operador.
- O model `Team` guarda **apenas** o nome da env (`keyEnvVar`), nunca o valor da chave.
- A UI de admin **nunca** exibe o valor de uma chave — só presença/ausência da env (✓/✗).
- **Dono sem time (ou time inativo) NÃO gera:** o produto fica pendente e é apenas contado no log; nunca é pausado por falta de time.
- **1 usuário = 1 time** (`User.teamId` opcional; relação simples, sem many-to-many).
- **Zero-touch pro operador:** mesmo botão e fluxo de hoje; a mudança é invisível para quem gera.
- Reaproveita os utils de `lib/worker-scheduling.ts` (`interleaveByOwner`, `runPool`, `createRateLimiter`, `withRateLimitRetry`, `isPermanentError`). Sem novas deps.
- `WORKER_CONCURRENCY` (padrão 5) e `WORKER_IMAGES_PER_MIN` (padrão 5) passam a valer **por lane**.
- Migração de banco é **aditiva** (todos os usuários começam sem time).

---

## File Structure

- `prisma/schema.prisma` — model `Team`; campo `User.teamId` + relação. (Task 1)
- `prisma/migrations/20260703120000_add_teams/migration.sql` — SQL aditivo. (Task 1)
- `lib/worker-scheduling.ts` — `partitionByTeam` (Task 2) e `planTeamLanes` (Task 3), puras.
- `tests/worker-scheduling.test.ts` — testes das duas funções novas. (Tasks 2, 3)
- `scripts/text-image-worker.ts` — `runCycle` multi-lane; `processProduct` recebe a chave da lane. (Task 4)
- `app/api/teams/route.ts` — GET (lista + presença da env) e POST (criar). (Task 5)
- `app/api/teams/[id]/route.ts` — PATCH (editar nome/keyEnvVar/active). (Task 5)
- `app/api/users/[id]/route.ts` — estende o PATCH para aceitar `teamId`. (Task 5)
- `components/TeamsPanel.tsx` — tela de gestão de times (admin). (Task 6)
- `components/UsersPanel.tsx` — coluna/seletor de time + aviso de cobertura. (Task 6)
- `app/settings/page.tsx` — carrega times + presença de env e passa aos painéis. (Task 6)

---

### Task 1: Model `Team` + `User.teamId` + migração

**Files:**
- Modify: `prisma/schema.prisma` (model `User` ~11-21; adicionar model `Team`)
- Create: `prisma/migrations/20260703120000_add_teams/migration.sql`

**Interfaces:**
- Consumes: nada.
- Produces: tabela `Team { id, name, keyEnvVar, active, createdAt, updatedAt }`; coluna `User.teamId String?` com FK `onDelete: SetNull`. Prisma Client com `prisma.team` e `user.teamId`.

- [ ] **Step 1: Adicionar o model `Team` no schema**

Em `prisma/schema.prisma`, logo após o model `User` (depois da linha `}` que fecha `User`, ~linha 21), inserir:

```prisma
// Time de operadores. Cada time usa UMA conta OpenAI propria (chave via env do
// servidor, nome em keyEnvVar). O worker roda uma lane por time. A chave NUNCA
// fica no banco - so o nome da env (ex.: "TEAM_1_KEY").
model Team {
  id         String   @id @default(cuid())
  name       String
  keyEnvVar  String
  active     Boolean  @default(true)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  members    User[]
}
```

- [ ] **Step 2: Adicionar `teamId`/relação no model `User`**

No model `User` (`prisma/schema.prisma`), adicionar as duas linhas antes do fechamento `}` (após `exportRecords ExportRecord[]`):

```prisma
  teamId        String?
  team          Team?         @relation(fields: [teamId], references: [id], onDelete: SetNull)
```

- [ ] **Step 3: Criar a migração SQL manual**

Criar `prisma/migrations/20260703120000_add_teams/migration.sql` com exatamente:

```sql
-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyEnvVar" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "User" ADD COLUMN "teamId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 4: Validar o schema e regenerar o client**

Run: `npx prisma validate`
Expected: `The schema at prisma/schema.prisma is valid 🚀`

Run: `npx prisma generate`
Expected: `Generated Prisma Client` sem erros.

> Nota: NÃO rodar `prisma migrate dev` aqui (exige DB de dev). A migração é aplicada no deploy via `prisma migrate deploy`. `prisma generate` não precisa de banco.

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros (o Prisma Client novo já expõe `prisma.team` e `user.teamId`).

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260703120000_add_teams/migration.sql
git commit -m "feat: model Team + User.teamId (migracao aditiva)"
```

---

### Task 2: `partitionByTeam` (pura) + testes

**Files:**
- Modify: `lib/worker-scheduling.ts` (adicionar função ao final)
- Test: `tests/worker-scheduling.test.ts` (adicionar describe)

**Interfaces:**
- Consumes: nada.
- Produces: `partitionByTeam<T>(items: T[], teamOf: (t: T) => string | null | undefined): { byTeam: Map<string, T[]>; semTime: T[] }`. Agrupa por chave de time; itens com `teamOf` nulo/vazio vão para `semTime`. Ordem interna (FIFO) preservada em cada grupo.

- [ ] **Step 1: Escrever o teste que falha**

Adicionar ao final de `tests/worker-scheduling.test.ts`:

```ts
import { partitionByTeam } from "@/lib/worker-scheduling";

describe("partitionByTeam", () => {
  it("agrupa por time, FIFO interno; sem time vai pro balde semTime", () => {
    const items = [
      { t: "T1", n: 1 }, { t: null, n: 2 }, { t: "T2", n: 3 },
      { t: "T1", n: 4 }, { t: "", n: 5 }, { t: "T2", n: 6 },
    ];
    const { byTeam, semTime } = partitionByTeam(items, (x) => x.t);
    expect(byTeam.get("T1")!.map((x) => x.n)).toEqual([1, 4]);
    expect(byTeam.get("T2")!.map((x) => x.n)).toEqual([3, 6]);
    expect(semTime.map((x) => x.n)).toEqual([2, 5]);
    expect([...byTeam.keys()]).toEqual(["T1", "T2"]); // so times com itens
  });

  it("lista vazia -> mapa vazio e semTime vazio", () => {
    const { byTeam, semTime } = partitionByTeam([], (x: { t: string | null }) => x.t);
    expect(byTeam.size).toBe(0);
    expect(semTime).toEqual([]);
  });
});
```

- [ ] **Step 2: Rodar o teste e ver falhar**

Run: `npx vitest run tests/worker-scheduling.test.ts -t partitionByTeam`
Expected: FAIL — `partitionByTeam is not a function` (ou erro de import).

- [ ] **Step 3: Implementar `partitionByTeam`**

Adicionar ao final de `lib/worker-scheduling.ts`:

```ts
// Agrupa itens por time do dono. Itens com time nulo/vazio caem em `semTime`
// (nao serao gerados neste ciclo). Ordem interna (FIFO) preservada por grupo.
export function partitionByTeam<T>(
  items: T[],
  teamOf: (t: T) => string | null | undefined
): { byTeam: Map<string, T[]>; semTime: T[] } {
  const byTeam = new Map<string, T[]>();
  const semTime: T[] = [];
  for (const it of items) {
    const k = teamOf(it);
    if (!k) { semTime.push(it); continue; }
    const g = byTeam.get(k);
    if (g) g.push(it);
    else byTeam.set(k, [it]);
  }
  return { byTeam, semTime };
}
```

- [ ] **Step 4: Rodar o teste e ver passar**

Run: `npx vitest run tests/worker-scheduling.test.ts -t partitionByTeam`
Expected: PASS (2 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/worker-scheduling.ts tests/worker-scheduling.test.ts
git commit -m "feat: partitionByTeam (agrupa produtos por time, isola sem-time)"
```

---

### Task 3: `planTeamLanes` (pura) + testes

**Files:**
- Modify: `lib/worker-scheduling.ts` (adicionar tipos + função ao final)
- Test: `tests/worker-scheduling.test.ts` (adicionar describe)

**Interfaces:**
- Consumes: `partitionByTeam` (Task 2).
- Produces:
  ```ts
  export type TeamLite = { id: string; name: string; keyEnvVar: string; active: boolean };
  export type TeamLane<T> = { team: TeamLite; apiKey: string; items: T[] };
  export function planTeamLanes<T>(
    items: T[],
    teams: TeamLite[],
    teamOf: (t: T) => string | null | undefined,
    keyOf: (envVar: string) => string | undefined
  ): { lanes: TeamLane<T>[]; notGenerated: T[]; skippedNoKey: TeamLite[] }
  ```
  - `lanes`: um por time **ativo, com produtos e com chave** presente (`apiKey` = valor resolvido, já `trim()`).
  - `notGenerated`: produtos sem time + produtos de time inativo/inexistente (não geram; precisam de atribuição).
  - `skippedNoKey`: times ativos com produtos mas **sem** a env da chave (produtos NÃO entram em `notGenerated` — voltam no próximo ciclo quando a env existir; a lista serve pra avisar o admin a setar a env).

- [ ] **Step 1: Escrever o teste que falha**

Adicionar ao final de `tests/worker-scheduling.test.ts`:

```ts
import { planTeamLanes } from "@/lib/worker-scheduling";
import type { TeamLite } from "@/lib/worker-scheduling";

describe("planTeamLanes", () => {
  const teams: TeamLite[] = [
    { id: "T1", name: "Time 1", keyEnvVar: "K1", active: true },
    { id: "T2", name: "Time 2", keyEnvVar: "K2", active: true },
    { id: "T3", name: "Time 3", keyEnvVar: "K3", active: false }, // inativo
  ];
  const env: Record<string, string> = { K1: "sk-um", K2: "  ", K3: "sk-tres" };
  const keyOf = (v: string) => env[v];

  it("roteia por time ativo com chave; chave certa em cada lane", () => {
    const items = [
      { id: "a", team: "T1" }, { id: "b", team: "T1" }, { id: "c", team: "T2" },
    ];
    const { lanes } = planTeamLanes(items, teams, (x) => x.team, keyOf);
    // T2 tem chave vazia (so espacos) -> nao vira lane. So T1.
    expect(lanes.length).toBe(1);
    expect(lanes[0].team.id).toBe("T1");
    expect(lanes[0].apiKey).toBe("sk-um");
    expect(lanes[0].items.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("time ativo sem chave -> skippedNoKey (itens nao geram, mas nao viram notGenerated)", () => {
    const items = [{ id: "c", team: "T2" }];
    const { lanes, skippedNoKey, notGenerated } = planTeamLanes(items, teams, (x) => x.team, keyOf);
    expect(lanes).toEqual([]);
    expect(skippedNoKey.map((t) => t.id)).toEqual(["T2"]);
    expect(notGenerated).toEqual([]);
  });

  it("sem time, time inativo e time inexistente -> notGenerated", () => {
    const items = [
      { id: "x", team: null },        // sem time
      { id: "y", team: "T3" },        // time inativo
      { id: "z", team: "T9" },        // time inexistente
    ];
    const { lanes, notGenerated } = planTeamLanes(items, teams, (x) => x.team, keyOf);
    expect(lanes).toEqual([]);
    expect(notGenerated.map((x) => x.id).sort()).toEqual(["x", "y", "z"]);
  });
});
```

- [ ] **Step 2: Rodar o teste e ver falhar**

Run: `npx vitest run tests/worker-scheduling.test.ts -t planTeamLanes`
Expected: FAIL — `planTeamLanes is not a function`.

- [ ] **Step 3: Implementar `planTeamLanes`**

Adicionar ao final de `lib/worker-scheduling.ts`:

```ts
export type TeamLite = { id: string; name: string; keyEnvVar: string; active: boolean };
export type TeamLane<T> = { team: TeamLite; apiKey: string; items: T[] };

// Monta as lanes do ciclo: uma por time ATIVO, com produtos e com a chave (env)
// presente. Produtos sem time ou de time inativo/inexistente vao pra
// `notGenerated` (precisam de atribuicao). Times ativos com produtos mas sem a
// env caem em `skippedNoKey` (avisa o admin; produtos voltam no proximo ciclo).
export function planTeamLanes<T>(
  items: T[],
  teams: TeamLite[],
  teamOf: (t: T) => string | null | undefined,
  keyOf: (envVar: string) => string | undefined
): { lanes: TeamLane<T>[]; notGenerated: T[]; skippedNoKey: TeamLite[] } {
  const { byTeam, semTime } = partitionByTeam(items, teamOf);
  const activeById = new Map(teams.filter((t) => t.active).map((t) => [t.id, t] as const));
  const lanes: TeamLane<T>[] = [];
  const notGenerated: T[] = [...semTime];
  const skippedNoKey: TeamLite[] = [];
  for (const [teamId, laneItems] of byTeam) {
    const team = activeById.get(teamId);
    if (!team) { notGenerated.push(...laneItems); continue; } // inativo ou inexistente
    const apiKey = (keyOf(team.keyEnvVar) || "").trim();
    if (!apiKey) { skippedNoKey.push(team); continue; }
    lanes.push({ team, apiKey, items: laneItems });
  }
  return { lanes, notGenerated, skippedNoKey };
}
```

- [ ] **Step 4: Rodar o teste e ver passar**

Run: `npx vitest run tests/worker-scheduling.test.ts -t planTeamLanes`
Expected: PASS (3 testes).

- [ ] **Step 5: Rodar o arquivo inteiro (garante que nada quebrou)**

Run: `npx vitest run tests/worker-scheduling.test.ts`
Expected: PASS (todos — os 12 antigos + partitionByTeam + planTeamLanes).

- [ ] **Step 6: Commit**

```bash
git add lib/worker-scheduling.ts tests/worker-scheduling.test.ts
git commit -m "feat: planTeamLanes (roteia produtos -> chave do time, isola sem-chave)"
```

---

### Task 4: Worker `runCycle` multi-lane

**Files:**
- Modify: `scripts/text-image-worker.ts` (`processProduct` ~94-276; bloco final do `runCycle` ~278-299; header de envs ~6-11; log do watch ~304)

**Interfaces:**
- Consumes: `planTeamLanes`, `interleaveByOwner`, `runPool`, `createRateLimiter` de `lib/worker-scheduling.ts`; `prisma.team`.
- Produces: comportamento novo do worker (uma lane por time). Nenhuma nova exportação.

- [ ] **Step 1: Incluir o time do dono no `findMany`**

Em `scripts/text-image-worker.ts`, no `include` do `findMany` (~linha 87), trocar:

```ts
      project: { select: { ownerId: true } },
```
por:
```ts
      project: { select: { ownerId: true, owner: { select: { teamId: true } } } },
```

- [ ] **Step 2: `processProduct` recebe a chave da lane (não o `billingKey` global)**

Trocar a assinatura de `processProduct` (~linha 94):
```ts
  async function processProduct(product: P): Promise<{ usd: number }> {
```
por:
```ts
  async function processProduct(
    product: P,
    lane: { apiKey: string; rateLimit: () => Promise<void> }
  ): Promise<{ usd: number }> {
```

Dentro dela, **remover** o guard do `billingKey` (a lane já garante chave). Apagar estas linhas (~155-158):
```ts
      if (!billingKey) {
        console.error(`  - ${slot}: SEM OPENAI_BILLING_KEY - erro claro, pulando.`);
        continue;
      }
```

Trocar a chamada de ritmo (~181) de `await rateLimit();` por `await lane.rateLimit();`.

Trocar, na chamada `generateOpenAiImage` (~185), `apiKey: billingKey,` por `apiKey: lane.apiKey,`.

- [ ] **Step 3: Reescrever o bloco final do `runCycle` (a partir de `const eligible`)**

Substituir o bloco atual (~278-299, de `// Fila justa:` até o `return products.length;`) por:

```ts
  // Elegibilidade (checagem barata, igual a de hoje).
  const eligible = products.filter((p) => {
    if (fromJsonString<string[]>(p.ownImages, []).some((u) => typeof u === "string" && u.trim())) return false;
    return pendingTextSlots(p.images, now).length > 0;
  });

  // Uma lane por TIME (cada time = uma conta OpenAI, chave via env do servidor).
  const teams = await prisma.team.findMany({
    where: { active: true },
    select: { id: true, name: true, keyEnvVar: true, active: true },
  });
  const { lanes, notGenerated, skippedNoKey } = planTeamLanes(
    eligible,
    teams,
    (p) => p.project?.owner?.teamId ?? null,
    (envVar) => process.env[envVar]
  );

  if (notGenerated.length) {
    console.warn(`[${stamp()}] ${notGenerated.length} produto(s) SEM TIME (nao gerados) - atribua o dono a um time.`);
  }
  for (const t of skippedNoKey) {
    console.error(`[${stamp()}] [time ${t.name}] SEM CHAVE (${t.keyEnvVar}) - pulando a lane. Configure a env no servidor.`);
  }

  // Cada lane: seu proprio ritmo (createRateLimiter), fila justa por dono
  // (interleaveByOwner) e pool de concorrencia. Lanes rodam em PARALELO.
  const laneUsd = await Promise.all(
    lanes.map(async (lane) => {
      const laneRate = createRateLimiter(imagesPerMin);
      const ordered = interleaveByOwner(lane.items, (p) => p.project?.ownerId ?? "sem-dono");
      const limited = limit > 0 ? ordered.slice(0, limit) : ordered;
      const outcomes = await runPool(limited, concurrency, (p) =>
        processProduct(p, { apiKey: lane.apiKey, rateLimit: laneRate })
      );
      const usd = outcomes.reduce((s, o) => s + (o?.usd ?? 0), 0);
      console.log(`[${stamp()}] [time ${lane.team.name}] ${limited.length} produto(s) processado(s) (~$${usd.toFixed(3)}).`);
      return usd;
    })
  );
  const totalUsd = laneUsd.reduce((s, u) => s + u, 0);

  const brl = usdToBrl(totalUsd, brlPerUsd);
  if (totalUsd > 0) {
    console.log(`[${stamp()}] ciclo: ~$${totalUsd.toFixed(3)} (~R$${brl.toFixed(2)}) em cards pagos (${lanes.length} time(s)).`);
    if (costCapBrl > 0 && brl > costCapBrl) {
      console.warn(`[${stamp()}] AVISO: custo do ciclo (R$${brl.toFixed(2)}) passou do teto R$${costCapBrl}.`);
    }
  }
  return products.length;
```

- [ ] **Step 4: Remover a `rateLimit` global e ajustar imports/envs**

O limiter agora é por lane, então a variável global de ritmo não é mais usada. Em `scripts/text-image-worker.ts`:

Remover a linha (~66) `const rateLimit = createRateLimiter(imagesPerMin);` (o `imagesPerMin` continua sendo lido e agora é passado por lane). Manter o import de `createRateLimiter` (usado dentro do `runCycle`).

Atualizar o cabeçalho de envs (comentário, ~6-11) para citar as chaves por time — trocar a linha `//       BRL_PER_USD (5.5), IMAGE_COST_CAP_BRL (aviso), AI_API_KEY (diretor de arte).` por:
```ts
//       BRL_PER_USD (5.5), IMAGE_COST_CAP_BRL (aviso), AI_API_KEY (diretor de arte).
//       Chaves por TIME: uma env por time (nome em Team.keyEnvVar, ex.: TEAM_1_KEY).
//       WORKER_CONCURRENCY e WORKER_IMAGES_PER_MIN valem POR LANE (por time).
```

> Nota: `billingKey`/`OPENAI_BILLING_KEY` continua sendo lido no topo, mas agora só é útil se algum `Team.keyEnvVar` apontar para `OPENAI_BILLING_KEY` (a conta principal como um dos times). Não remover a leitura — não quebra nada.

- [ ] **Step 5: Garantir que os testes de orquestração seguem verdes**

Run: `npx vitest run tests/worker-scheduling.test.ts`
Expected: PASS (todos).

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 7: Dry-run manual do worker (valida a montagem das lanes sem gastar)**

Run: `npx tsx scripts/text-image-worker.ts --dry`
Expected: roda um ciclo e imprime, conforme os dados, as linhas de `[time ...]` e/ou `N produto(s) SEM TIME (nao gerados)` e/ou `[time ...] SEM CHAVE (...)`. Sem chamada paga (dry). Se o banco não tiver `Team` ainda, deve apenas listar tudo como SEM TIME (comportamento seguro, não gera).

- [ ] **Step 8: Commit**

```bash
git add scripts/text-image-worker.ts
git commit -m "feat: worker roda uma lane por time (chave/ritmo/pool por lane)"
```

---

### Task 5: API de times + atribuição de usuário a time

**Files:**
- Create: `app/api/teams/route.ts`
- Create: `app/api/teams/[id]/route.ts`
- Modify: `app/api/users/[id]/route.ts` (PATCH ~7-37, aceitar `teamId`)

**Interfaces:**
- Consumes: `getSessionUser`, `isAdmin` de `@/lib/session`; `prisma.team`, `prisma.user` (Task 1).
- Produces:
  - `GET /api/teams` → `{ ok: true, teams: { id, name, keyEnvVar, active, keyPresent, members }[] }` (`keyPresent` = env existe e não-vazia; nunca o valor). `POST /api/teams` `{ name, keyEnvVar }` → cria.
  - `PATCH /api/teams/[id]` `{ name?, keyEnvVar?, active? }` → edita.
  - `PATCH /api/users/[id]` passa a aceitar `teamId: string | null` (valida que o time existe quando não-nulo).

- [ ] **Step 1: Criar `app/api/teams/route.ts`**

```ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Presenca da env da chave (NUNCA o valor) - a chave paga fica so no servidor.
function keyPresent(keyEnvVar: string): boolean {
  return Boolean((process.env[keyEnvVar] || "").trim());
}

export async function GET() {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const teams = await prisma.team.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, keyEnvVar: true, active: true, _count: { select: { members: true } } },
  });
  return NextResponse.json({
    ok: true,
    teams: teams.map((t) => ({
      id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, active: t.active,
      keyPresent: keyPresent(t.keyEnvVar), members: t._count.members,
    })),
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const name = String(payload.name ?? "").trim();
  const keyEnvVar = String(payload.keyEnvVar ?? "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome do time." }, { status: 400 });
  if (!keyEnvVar) return NextResponse.json({ ok: false, error: "Informe o nome da env da chave (ex.: TEAM_1_KEY)." }, { status: 400 });

  const created = await prisma.team.create({
    data: { name, keyEnvVar },
    select: { id: true, name: true, keyEnvVar: true, active: true },
  });
  return NextResponse.json({ ok: true, team: { ...created, keyPresent: keyPresent(created.keyEnvVar), members: 0 } });
}
```

- [ ] **Step 2: Criar `app/api/teams/[id]/route.ts`**

```ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await getSessionUser();
  if (!isAdmin(admin)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const { id } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof payload.name === "string" && payload.name.trim()) data.name = payload.name.trim();
  if (typeof payload.keyEnvVar === "string" && payload.keyEnvVar.trim()) data.keyEnvVar = payload.keyEnvVar.trim();
  if (typeof payload.active === "boolean") data.active = payload.active;
  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  const updated = await prisma.team.update({
    where: { id }, data,
    select: { id: true, name: true, keyEnvVar: true, active: true },
  });
  const present = Boolean((process.env[updated.keyEnvVar] || "").trim());
  return NextResponse.json({ ok: true, team: { ...updated, keyPresent: present } });
}
```

- [ ] **Step 3: Estender o PATCH de usuário para aceitar `teamId`**

Em `app/api/users/[id]/route.ts`, dentro do `PATCH`, antes do check `if (!Object.keys(data).length)` (~linha 29), adicionar:

```ts
  if ("teamId" in payload) {
    const teamId = payload.teamId;
    if (teamId === null || teamId === "") {
      data.teamId = null;
    } else if (typeof teamId === "string") {
      const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
      if (!team) return NextResponse.json({ ok: false, error: "Time nao encontrado." }, { status: 400 });
      data.teamId = teamId;
    }
  }
```

E incluir `teamId` no `select` do `update` (~linha 34), trocando:
```ts
    select: { id: true, email: true, name: true, role: true }
```
por:
```ts
    select: { id: true, email: true, name: true, role: true, teamId: true }
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add app/api/teams/route.ts app/api/teams/[id]/route.ts app/api/users/[id]/route.ts
git commit -m "feat: API de times (CRUD + presenca de env) e atribuicao user->time"
```

---

### Task 6: Tela de admin — TeamsPanel + seletor de time + aviso de cobertura

**Files:**
- Create: `components/TeamsPanel.tsx`
- Modify: `components/UsersPanel.tsx` (tipo `UserRow`, props, tabela)
- Modify: `app/settings/page.tsx` (carregar times + `keyPresent`; passar aos painéis)

**Interfaces:**
- Consumes: `GET/POST /api/teams`, `PATCH /api/teams/[id]`, `PATCH /api/users/[id]` (Task 5); `Button, Card, Input` de `@/components/ui`.
- Produces: painel de times e seletor de time por usuário na página de configurações (só admin).

- [ ] **Step 1: Criar `components/TeamsPanel.tsx`**

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Users2 } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";

export type TeamRow = {
  id: string;
  name: string;
  keyEnvVar: string;
  active: boolean;
  keyPresent: boolean;
  members: number;
};

// Gestao de times (apenas admin): cada time usa uma conta OpenAI propria, com a
// chave numa env do servidor (o painel mostra so se a env EXISTE, nunca o valor).
export function TeamsPanel({ teams }: { teams: TeamRow[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [keyEnvVar, setKeyEnvVar] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function createTeam() {
    setCreating(true);
    setMessage(null);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, keyEnvVar }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar time.");
      setName("");
      setKeyEnvVar("");
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao criar time." });
    } finally {
      setCreating(false);
    }
  }

  async function patchTeam(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    setMessage(null);
    const res = await fetch(`/api/teams/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao atualizar time." });
      return;
    }
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <Users2 size={18} />
        <h2 className="text-base font-semibold">Times e chaves OpenAI</h2>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Cada time usa uma conta OpenAI propria. A chave fica numa env do servidor (ex.: <code>TEAM_1_KEY</code>);
        aqui voce cadastra so o NOME da env. O worker roda uma lane por time.
      </p>

      <div className="mb-5 grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-4 sm:grid-cols-[2fr_2fr_auto]">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do time (ex.: Time 1)" />
        <Input value={keyEnvVar} onChange={(e) => setKeyEnvVar(e.target.value)} placeholder="Env da chave (ex.: TEAM_1_KEY)" />
        <Button onClick={createTeam} disabled={creating || !name.trim() || !keyEnvVar.trim()}>
          {creating ? "Criando..." : "Criar time"}
        </Button>
      </div>

      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr>
            <th className="py-2">Nome</th>
            <th className="py-2">Env da chave</th>
            <th className="py-2">Chave no servidor</th>
            <th className="py-2">Membros</th>
            <th className="py-2 text-right">Acoes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {teams.map((t) => (
            <tr key={t.id} className={t.active ? "" : "opacity-50"}>
              <td className="py-2.5 font-medium text-slate-900">{t.name}</td>
              <td className="py-2.5 font-mono text-xs text-slate-600">{t.keyEnvVar}</td>
              <td className="py-2.5">
                {t.keyPresent
                  ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">✓ presente</span>
                  : <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">✗ ausente</span>}
              </td>
              <td className="py-2.5 text-slate-600">{t.members}</td>
              <td className="py-2.5 text-right">
                <Button variant="ghost" className="h-8 px-3 text-xs" disabled={busyId === t.id}
                  onClick={() => patchTeam(t.id, { active: !t.active })}>
                  {t.active ? "Desativar" : "Ativar"}
                </Button>
              </td>
            </tr>
          ))}
          {!teams.length && (
            <tr><td colSpan={5} className="py-4 text-center text-slate-400">Nenhum time ainda.</td></tr>
          )}
        </tbody>
      </table>
      {message && (
        <p className={message.type === "error" ? "mt-3 text-sm font-medium text-red-700" : "mt-3 text-sm font-medium text-emerald-700"}>{message.text}</p>
      )}
    </Card>
  );
}
```

- [ ] **Step 2: `UsersPanel` — receber times, mostrar seletor e aviso de cobertura**

Em `components/UsersPanel.tsx`:

(a) Estender o tipo `UserRow` (~8-15), adicionar `teamId`:
```ts
type UserRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
  projects: number;
  teamId: string | null;
};
```

(b) Trocar a assinatura do componente (~18) para receber `teams`:
```ts
export function UsersPanel({
  users, currentUserId, teams,
}: { users: UserRow[]; currentUserId: string; teams: { id: string; name: string }[] }) {
```

(c) Adicionar a função de atribuição (logo após `toggleRole`, ~86):
```ts
  async function assignTeam(userId: string, teamId: string) {
    setBusyId(userId);
    setMessage(null);
    const response = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ teamId: teamId || null }),
    });
    const data = await response.json().catch(() => ({}));
    setBusyId(null);
    if (!response.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao atribuir time." });
      return;
    }
    router.refresh();
  }
```

(d) Aviso de cobertura — logo depois da abertura `<Card className="p-5">` e antes do cabeçalho (~89), inserir:
```tsx
      {users.filter((u) => !u.teamId).length > 0 && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          ⚠️ {users.filter((u) => !u.teamId).length} usuario(s) sem time — os produtos deles NAO serao gerados ate serem atribuidos a um time.
        </div>
      )}
```

(e) Coluna "Time" no cabeçalho da tabela — adicionar um `<th>` antes de "Acoes" (~119):
```tsx
            <th className="py-2">Time</th>
            <th className="py-2 text-right">Acoes</th>
```

(f) Célula do seletor de time em cada linha — adicionar um `<td>` antes do `<td>` de Ações (~136):
```tsx
              <td className="py-2.5">
                <select
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                  value={row.teamId ?? ""}
                  disabled={busyId === row.id}
                  onChange={(e) => assignTeam(row.id, e.target.value)}
                >
                  <option value="">— sem time —</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </td>
```

- [ ] **Step 3: `settings/page.tsx` — carregar times + presença de env e passar aos painéis**

Em `app/settings/page.tsx`:

(a) Adicionar `TeamsPanel` ao import de componentes (após a linha de `UsersPanel`, ~7):
```ts
import { TeamsPanel } from "@/components/TeamsPanel";
```

(b) Carregar `teamId` nos usuários e a lista de times (dentro do bloco `isAdmin(user)`, junto do `users`/`auditLogs`, ~16-24). Trocar o `select` do `prisma.user.findMany` para incluir `teamId`:
```ts
        select: { id: true, email: true, name: true, role: true, createdAt: true, teamId: true, _count: { select: { projects: true } } }
```
E adicionar, logo após o `auditLogs`:
```ts
  const teamRows = isAdmin(user)
    ? await prisma.team.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, keyEnvVar: true, active: true, _count: { select: { members: true } } },
      })
    : [];
  const teams = teamRows.map((t) => ({
    id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, active: t.active,
    keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim()), members: t._count.members,
  }));
```

(c) Renderizar o `TeamsPanel` (antes do `UsersPanel`, ~35) e passar `teams` ao `UsersPanel`. Trocar o bloco do `UsersPanel`:
```tsx
        {isAdmin(user) && <TeamsPanel teams={teams} />}
        {isAdmin(user) && (
          <UsersPanel
            users={users.map((row) => ({
              id: row.id,
              email: row.email,
              name: row.name,
              role: row.role,
              createdAt: row.createdAt.toISOString(),
              projects: row._count.projects,
              teamId: row.teamId,
            }))}
            currentUserId={user.id}
            teams={teams.map((t) => ({ id: t.id, name: t.name }))}
          />
        )}
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Build (garante que a página compila no Next)**

Run: `npx next build`
Expected: build conclui sem erros de tipo/compilação na rota `/settings`.

- [ ] **Step 6: Commit**

```bash
git add components/TeamsPanel.tsx components/UsersPanel.tsx app/settings/page.tsx
git commit -m "feat: tela de admin de times + seletor de time por usuario + aviso de cobertura"
```

---

## Rollout (pós-implementação, fora dos commits)

1. Deploy do app + worker; aplicar a migração (`prisma migrate deploy`).
2. No EasyPanel, setar `TEAM_1_KEY`…`TEAM_5_KEY` (as 5 contas OpenAI). Reaproveitar `OPENAI_BILLING_KEY` como a env de um dos times, se quiser.
3. Em `/settings` (admin), criar os 5 times (nome + `keyEnvVar`) e conferir "✓ presente" em cada um.
4. Atribuir todos os operadores (e a conta suporte) a um time. Zerar o aviso "usuarios sem time".
5. Validar com 2 times gerando ao mesmo tempo: os logs mostram `[time X]` e `[time Y]` em paralelo, e a contabilidade por lane bate.

## Notas de execução

- **`--limit` agora é por lane** (antes era global). É flag de debug; documentado no comportamento.
- **`--dry`** lista as lanes montadas e os baldes (sem time / sem chave) sem gastar.
- Tarefas 5 e 6 são verificadas por `tsc`/`next build` (o repo não tem harness de teste de rota) — as funções de roteamento críticas já têm testes unitários nas Tarefas 2 e 3.
