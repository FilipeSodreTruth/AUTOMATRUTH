# Relatório de Imagens Pagas (OpenAI) na aba Uso — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar à aba Uso (Codex) um relatório de geração de imagens PAGAS pela chave OpenAI, com visões por time e por usuário, mostrando quantas imagens foram geradas e quanto foi gasto por imagem, pessoa e time — mantendo intacta a seção atual do Codex.

**Architecture:** Um ledger append-only `PaidImageLog` (1 linha por chamada paga à OpenAI, desnormalizado como o `AuditLog` para sobreviver a exclusões de produto/projeto/usuário/time) é gravado pelo `text-image-worker.ts` no momento exato da cobrança — capturando também regenerações, que hoje se perdem no upsert do `ProductImage`. Um script de backfill importa o histórico existente como piso. A página `/usage` agrega o ledger (funções puras em `lib/paid-image-report.ts`) e renderiza a nova seção com toggle Por time / Por usuário via querystring (tudo server component, sem JS de cliente).

**Tech Stack:** Next.js 15 (App Router, server components), Prisma 5 + PostgreSQL, Vitest 2, componentes HUD existentes (`Panel`, `StatTile`, `Chip`, `Kicker`).

## Global Constraints

- Não alterar o comportamento de geração do worker: falha ao gravar o ledger NUNCA pode derrubar/re-tentar uma geração já paga (o retry causaria nova cobrança).
- A seção Codex existente da página `/usage` permanece como está (gauges + tabelas por projeto/produto).
- Permissões: `admin` vê tudo; `operador` vê apenas as próprias linhas (`userId = user.id`) — mesmo critério de visibilidade da página atual.
- Textos de UI em pt-BR sem acentos nos identificadores (padrão do projeto: comentários/labels usam "geracao", "usuario" etc. — seguir o estilo dos arquivos vizinhos).
- Custo por imagem = `estimateImageUsd(model, quality, true)` de `lib/image-cost.ts` (sempre com 1 referência); conversão BRL via env `BRL_PER_USD` (default 5.5).
- Slots pagos = `TEXT_SLOTS` (`2-especificacoes`, `3-avaliacoes`) de `lib/image-roles.ts`; slots fotográficos (1/4) são do robô Codex (assinatura, sem custo por imagem).
- Testes com Vitest seguindo o padrão de mock do repo (`vi.hoisted` + `vi.mock("@/lib/prisma", ...)` — ver `tests/image-claim.test.ts`).

## Estrutura de arquivos

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `prisma/schema.prisma` | Modificar | Novo modelo `PaidImageLog` (ledger) |
| `prisma/migrations/*_paid_image_log/` | Criar (via migrate) | Migração da tabela |
| `lib/paid-image-log.ts` | Criar | `buildPaidImageLog` (puro) + `recordPaidImage` (grava, nunca lança) |
| `tests/paid-image-log.test.ts` | Criar | Testes do builder e do swallow de erro |
| `scripts/text-image-worker.ts` | Modificar | Gravar 1 linha no ledger logo após cada chamada paga |
| `scripts/backfill-paid-image-log.ts` | Criar | Importar histórico do `ProductImage` (piso, idempotente) |
| `lib/paid-image-report.ts` | Criar | `summarizePaid` + `groupPaid` (agregações puras) |
| `tests/paid-image-report.test.ts` | Criar | Testes das agregações |
| `components/usage/PaidImagesSection.tsx` | Criar | Seção visual do relatório (server component) |
| `app/usage/page.tsx` | Modificar | Buscar ledger, filtros (view/period), renderizar seção |

---

### Task 1: Modelo `PaidImageLog` no Prisma

**Files:**
- Modify: `prisma/schema.prisma` (após o modelo `CodexUsage`, ~linha 248)

**Interfaces:**
- Produces: tabela/cliente `prisma.paidImageLog` com os campos abaixo (usados pelas Tasks 2–6).

- [ ] **Step 1: Adicionar o modelo ao schema**

Inserir em `prisma/schema.prisma`, logo após o modelo `CodexUsage`:

```prisma
// Ledger APPEND-ONLY de chamadas PAGAS de geracao de imagem (OpenAI, chave por
// time). Uma linha por chamada bem-sucedida — inclui REGENERACOES (ProductImage
// guarda so a ULTIMA versao por slot via upsert, entao ela sozinha e um piso).
// Tudo desnormalizado de proposito, como o AuditLog: a contabilidade precisa
// sobreviver se produto/projeto/usuario/time forem apagados (por isso SEM FK).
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
```

- [ ] **Step 2: Validar o schema**

Run: `npx prisma validate`
Expected: `The schema at prisma\schema.prisma is valid`

- [ ] **Step 3: Gerar a migração e o client**

Run: `npx prisma migrate dev --name paid_image_log`
Expected: nova pasta `prisma/migrations/<timestamp>_paid_image_log/` com `CREATE TABLE "PaidImageLog"` e client regenerado sem erro. (Requer `DATABASE_URL` de desenvolvimento; se o ambiente só tiver o banco de produção, usar `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` para gerar o SQL e criar a pasta manualmente no padrão das existentes, depois `npx prisma generate`.)

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): ledger PaidImageLog para chamadas pagas de imagem (OpenAI)"
```

---

### Task 2: `lib/paid-image-log.ts` — builder + gravação segura

**Files:**
- Create: `lib/paid-image-log.ts`
- Test: `tests/paid-image-log.test.ts`

**Interfaces:**
- Consumes: `prisma.paidImageLog.create` (Task 1).
- Produces:
  - `type PaidImageInput = { source?: "worker" | "backfill"; backfillKey?: string | null; productReviewId?: string | null; productName?: string | null; sku?: string | null; slot: string; projectId?: string | null; projectName?: string | null; userId?: string | null; userEmail?: string | null; team?: { id: string; name: string; keyEnvVar: string } | null; model: string; quality: string; costUsd: number; tokens?: { total: number | null; input: number | null; output: number | null } | null; createdAt?: Date }`
  - `buildPaidImageLog(input: PaidImageInput): Prisma.PaidImageLogCreateManyInput` (função pura)
  - `recordPaidImage(input: PaidImageInput): Promise<void>` (nunca lança)

- [ ] **Step 1: Escrever os testes que falham**

Criar `tests/paid-image-log.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { paidImageLog: { create } } }));

import { buildPaidImageLog, recordPaidImage } from "@/lib/paid-image-log";

beforeEach(() => { create.mockReset(); });

describe("buildPaidImageLog", () => {
  it("desnormaliza o time em teamId/teamName/keyEnvVar", () => {
    const data = buildPaidImageLog({
      slot: "2-especificacoes", model: "gpt-image-1.5", quality: "medium", costUsd: 0.046,
      team: { id: "t1", name: "gods", keyEnvVar: "TEAM_1_KEY" },
    });
    expect(data).toMatchObject({ teamId: "t1", teamName: "gods", keyEnvVar: "TEAM_1_KEY", source: "worker" });
  });

  it("sem time: campos de time nulos e defaults preenchidos", () => {
    const data = buildPaidImageLog({ slot: "3-avaliacoes", model: "m", quality: "q", costUsd: 0.01 });
    expect(data).toMatchObject({ teamId: null, teamName: null, keyEnvVar: null, backfillKey: null, userId: null });
    expect(data).not.toHaveProperty("createdAt");
  });

  it("backfill: propaga source, backfillKey e createdAt historico", () => {
    const when = new Date("2026-06-01T12:00:00Z");
    const data = buildPaidImageLog({
      source: "backfill", backfillKey: "img_123", slot: "2-especificacoes",
      model: "gpt-image-1.5", quality: "medium", costUsd: 0.046, createdAt: when,
      tokens: { total: 5000, input: 1000, output: 4000 },
    });
    expect(data).toMatchObject({ source: "backfill", backfillKey: "img_123", createdAt: when, tokensTotal: 5000, tokensInput: 1000, tokensOutput: 4000 });
  });
});

describe("recordPaidImage", () => {
  it("grava via prisma.paidImageLog.create", async () => {
    create.mockResolvedValue({ id: "x" });
    await recordPaidImage({ slot: "2-especificacoes", model: "m", quality: "q", costUsd: 0.05 });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ slot: "2-especificacoes", costUsd: 0.05 });
  });

  it("NUNCA lanca se o banco falhar (a chamada paga ja aconteceu)", async () => {
    create.mockRejectedValue(new Error("db down"));
    await expect(
      recordPaidImage({ slot: "2-especificacoes", model: "m", quality: "q", costUsd: 0.05 })
    ).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/paid-image-log.test.ts`
Expected: FAIL — `Cannot find module '@/lib/paid-image-log'` (ou equivalente).

- [ ] **Step 3: Implementar `lib/paid-image-log.ts`**

```ts
import { prisma } from "@/lib/prisma";

// Entrada de UMA chamada paga de imagem (OpenAI). "team" chega do lane do worker
// (TeamLite) ou do join no backfill; e desnormalizado aqui de proposito (ledger
// sem FK, ver comentario do modelo PaidImageLog no schema).
export type PaidImageInput = {
  source?: "worker" | "backfill";
  backfillKey?: string | null;
  productReviewId?: string | null;
  productName?: string | null;
  sku?: string | null;
  slot: string;
  projectId?: string | null;
  projectName?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  team?: { id: string; name: string; keyEnvVar: string } | null;
  model: string;
  quality: string;
  costUsd: number;
  tokens?: { total: number | null; input: number | null; output: number | null } | null;
  createdAt?: Date;
};

export function buildPaidImageLog(input: PaidImageInput) {
  return {
    source: input.source ?? "worker",
    backfillKey: input.backfillKey ?? null,
    productReviewId: input.productReviewId ?? null,
    productName: input.productName ?? null,
    sku: input.sku ?? null,
    slot: input.slot,
    projectId: input.projectId ?? null,
    projectName: input.projectName ?? null,
    userId: input.userId ?? null,
    userEmail: input.userEmail ?? null,
    teamId: input.team?.id ?? null,
    teamName: input.team?.name ?? null,
    keyEnvVar: input.team?.keyEnvVar ?? null,
    model: input.model,
    quality: input.quality,
    costUsd: input.costUsd,
    tokensTotal: input.tokens?.total ?? null,
    tokensInput: input.tokens?.input ?? null,
    tokensOutput: input.tokens?.output ?? null,
    ...(input.createdAt ? { createdAt: input.createdAt } : {}),
  };
}

// Nunca lanca: a chamada paga JA aconteceu; se falhar aqui e o erro subisse, o
// worker faria release+retry do slot = NOVA cobranca. Loga e segue.
export async function recordPaidImage(input: PaidImageInput): Promise<void> {
  try {
    await prisma.paidImageLog.create({ data: buildPaidImageLog(input) });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[paid-image-log] falha ao registrar ${input.productReviewId ?? "?"}/${input.slot}: ${msg}`);
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/paid-image-log.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/paid-image-log.ts tests/paid-image-log.test.ts
git commit -m "feat(lib): builder + gravacao segura do ledger de imagens pagas"
```

---

### Task 3: Worker grava o ledger a cada chamada paga

**Files:**
- Modify: `scripts/text-image-worker.ts` (select ~linha 87, assinatura de `processProduct` ~linha 94, ponto de custo ~linha 192, chamada do pool ~linha 308)

**Interfaces:**
- Consumes: `recordPaidImage` (Task 2); `lane.team` já existe no escopo de `lanes.map` (tipo `TeamLite` de `lib/worker-scheduling.ts`, que tem `id`, `name`, `keyEnvVar`, `active`).

- [ ] **Step 1: Enriquecer o select do projeto**

Em `runCycle`, trocar a linha do include `project`:

```ts
// antes
project: { select: { ownerId: true, owner: { select: { teamId: true } } } },
// depois
project: { select: { name: true, ownerId: true, owner: { select: { email: true, teamId: true } } } },
```

(`planTeamLanes` continua lendo `p.project?.owner?.teamId` e `interleaveByOwner` lê `p.project?.ownerId` — ambos preservados.)

- [ ] **Step 2: Passar o time para `processProduct`**

Assinatura:

```ts
async function processProduct(
  product: P,
  lane: { apiKey: string; rateLimit: () => Promise<void>; team: { id: string; name: string; keyEnvVar: string } }
): Promise<{ usd: number }> {
```

E no call site dentro de `lanes.map`:

```ts
const outcomes = await runPool(limited, concurrency, (p) =>
  processProduct(p, { apiKey: lane.apiKey, rateLimit: laneRate, team: lane.team })
);
```

- [ ] **Step 3: Gravar o ledger imediatamente após contar o custo**

Adicionar o import no topo:

```ts
import { recordPaidImage } from "../lib/paid-image-log";
```

E logo após `usd += imgUsd;` (mesmo racional do comentário existente: contabilizar ANTES de qualquer null-guard, para não perder a cobrança se o card for pulado):

```ts
        const imgUsd = estimateImageUsd(model, quality, true);
        usd += imgUsd;
        // Ledger de cobranca: 1 linha por chamada paga (inclui regeneracoes).
        // recordPaidImage nunca lanca — falha de log nao pode causar retry pago.
        await recordPaidImage({
          productReviewId: product.id,
          productName: product.originalName,
          sku: product.sku,
          slot,
          projectId: product.projectId,
          projectName: product.project?.name ?? null,
          userId: product.project?.ownerId ?? null,
          userEmail: product.project?.owner?.email ?? null,
          team: lane.team,
          model,
          quality,
          costUsd: imgUsd,
          tokens: result.usage,
        });
```

- [ ] **Step 4: Verificar tipos e suíte**

Run: `npx tsc --noEmit && npx vitest run`
Expected: sem erros de tipo; todos os testes existentes passam.

- [ ] **Step 5: Sanity check em dry-run**

Run: `npm run image-worker -- --dry`
Expected: roda o ciclo em modo dry (não gera, não grava ledger) e termina com exit 0 — confirma que o worker sobe com as mudanças.

- [ ] **Step 6: Commit**

```bash
git add scripts/text-image-worker.ts
git commit -m "feat(worker): registra cada chamada paga no ledger PaidImageLog"
```

---

### Task 4: Backfill do histórico (piso)

**Files:**
- Create: `scripts/backfill-paid-image-log.ts`

**Interfaces:**
- Consumes: `buildPaidImageLog` (Task 2), `estimateImageUsd` (`lib/image-cost.ts`), `TEXT_SLOTS` (`lib/image-roles.ts`), `prisma.paidImageLog.createMany`.
- Produces: linhas `source: "backfill"` com `backfillKey = ProductImage.id` (idempotência garantida pelo `@unique` + `skipDuplicates`).

- [ ] **Step 1: Escrever o script**

Criar `scripts/backfill-paid-image-log.ts`:

```ts
// Backfill (roda UMA vez, idempotente) do ledger PaidImageLog a partir do
// ProductImage existente: 1 linha por slot de TEXTO ja gerado (PISO — o upsert
// do ProductImage descartou regeneracoes antigas; daqui pra frente o worker
// grava o valor real). Atribuicao usa o dono/time ATUAL do projeto (melhor
// aproximacao disponivel para o historico).
//
// Uso (precisa do DATABASE_URL de PRODUCAO):
//   npx tsx scripts/backfill-paid-image-log.ts --dry     (conferir antes)
//   npx tsx scripts/backfill-paid-image-log.ts
//   (opcional) --model gpt-image-1.5 --quality medium
import { prisma } from "../lib/prisma";
import { estimateImageUsd } from "../lib/image-cost";
import { TEXT_SLOTS } from "../lib/image-roles";
import { buildPaidImageLog } from "../lib/paid-image-log";

const PAID_STATUS = ["pending_review", "approved", "rejected"];

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

async function main() {
  const model = arg("model", "gpt-image-1.5")!;
  const quality = arg("quality", "medium")!;
  const dry = process.argv.includes("--dry");
  const costUsd = estimateImageUsd(model, quality, true);

  const images = await prisma.productImage.findMany({
    where: { slot: { in: [...TEXT_SLOTS] }, status: { in: PAID_STATUS } },
    select: {
      id: true, slot: true, tokensTotal: true, tokensInput: true, tokensOutput: true, createdAt: true,
      productReview: {
        select: {
          id: true, originalName: true, sku: true, projectId: true,
          project: {
            select: {
              name: true, ownerId: true,
              owner: { select: { email: true, team: { select: { id: true, name: true, keyEnvVar: true } } } },
            },
          },
        },
      },
    },
  });

  const data = images.map((img) =>
    buildPaidImageLog({
      source: "backfill",
      backfillKey: img.id,
      productReviewId: img.productReview.id,
      productName: img.productReview.originalName,
      sku: img.productReview.sku,
      slot: img.slot,
      projectId: img.productReview.projectId,
      projectName: img.productReview.project?.name ?? null,
      userId: img.productReview.project?.ownerId ?? null,
      userEmail: img.productReview.project?.owner?.email ?? null,
      team: img.productReview.project?.owner?.team ?? null,
      model,
      quality,
      costUsd,
      tokens: { total: img.tokensTotal, input: img.tokensInput, output: img.tokensOutput },
      createdAt: img.createdAt,
    })
  );

  console.log(`Imagens pagas encontradas no ProductImage: ${data.length} (custo estimado por img: $${costUsd.toFixed(3)})`);
  if (dry) {
    console.log("(dry) nada gravado. Rode sem --dry para importar.");
    return;
  }
  const res = await prisma.paidImageLog.createMany({ data, skipDuplicates: true });
  console.log(`>>> ${res.count} registro(s) criado(s) no ledger (${data.length - res.count} ja existiam — pulados).`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
```

- [ ] **Step 2: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Testar em dry-run contra o banco disponível**

Run: `npx tsx scripts/backfill-paid-image-log.ts --dry`
Expected: imprime a contagem de imagens pagas e `(dry) nada gravado.` (Contra o banco de dev pode ser 0 — o objetivo aqui é validar que roda; a execução real é em produção, após o deploy da Task 1.)

- [ ] **Step 4: Rodar duas vezes sem --dry (idempotência)**

Run: `npx tsx scripts/backfill-paid-image-log.ts && npx tsx scripts/backfill-paid-image-log.ts`
Expected: 1ª execução cria N registros; 2ª execução cria 0 (`N ja existiam — pulados`).

- [ ] **Step 5: Commit**

```bash
git add scripts/backfill-paid-image-log.ts
git commit -m "feat(scripts): backfill do ledger de imagens pagas a partir do ProductImage"
```

---

### Task 5: `lib/paid-image-report.ts` — agregações puras

**Files:**
- Create: `lib/paid-image-report.ts`
- Test: `tests/paid-image-report.test.ts`

**Interfaces:**
- Produces:
  - `type PaidLogEntry = { teamId: string | null; teamName: string | null; userId: string | null; userEmail: string | null; costUsd: number }`
  - `type PaidGroupRow = { key: string; label: string; images: number; costUsd: number; avgUsd: number }`
  - `summarizePaid(rows: PaidLogEntry[]): { images: number; costUsd: number; avgUsd: number }`
  - `groupPaid(rows: PaidLogEntry[], by: "team" | "user"): PaidGroupRow[]` (ordenado por `costUsd` desc)

- [ ] **Step 1: Escrever os testes que falham**

Criar `tests/paid-image-report.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { summarizePaid, groupPaid, type PaidLogEntry } from "@/lib/paid-image-report";

const row = (over: Partial<PaidLogEntry>): PaidLogEntry => ({
  teamId: "t1", teamName: "gods", userId: "u1", userEmail: "a@x.com", costUsd: 0.05, ...over,
});

describe("summarizePaid", () => {
  it("soma imagens e custo, calcula a media", () => {
    const s = summarizePaid([row({}), row({ costUsd: 0.15 })]);
    expect(s.images).toBe(2);
    expect(s.costUsd).toBeCloseTo(0.2);
    expect(s.avgUsd).toBeCloseTo(0.1);
  });

  it("vazio: tudo zero (sem divisao por zero)", () => {
    expect(summarizePaid([])).toEqual({ images: 0, costUsd: 0, avgUsd: 0 });
  });
});

describe("groupPaid", () => {
  const rows = [
    row({}),
    row({ costUsd: 0.15 }),
    row({ teamId: "t2", teamName: "titans", userId: "u2", userEmail: "b@x.com", costUsd: 0.5 }),
    row({ teamId: null, teamName: null, userId: null, userEmail: null, costUsd: 0.01 }),
  ];

  it("por time: agrupa, calcula media e ordena por custo desc", () => {
    const g = groupPaid(rows, "team");
    expect(g.map((r) => r.label)).toEqual(["titans", "gods", "(sem time)"]);
    expect(g[1]).toMatchObject({ images: 2 });
    expect(g[1].costUsd).toBeCloseTo(0.2);
    expect(g[1].avgUsd).toBeCloseTo(0.1);
  });

  it("por usuario: usa o email como label e agrupa nulos em (sem usuario)", () => {
    const g = groupPaid(rows, "user");
    expect(g.map((r) => r.label)).toEqual(["b@x.com", "a@x.com", "(sem usuario)"]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/paid-image-report.test.ts`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implementar `lib/paid-image-report.ts`**

```ts
// Agregacoes PURAS do ledger PaidImageLog para a aba Uso. Recebem linhas ja
// filtradas (permissao/periodo ficam na page) e devolvem grupos prontos p/ tabela.

export type PaidLogEntry = {
  teamId: string | null;
  teamName: string | null;
  userId: string | null;
  userEmail: string | null;
  costUsd: number;
};

export type PaidGroupRow = { key: string; label: string; images: number; costUsd: number; avgUsd: number };

export function summarizePaid(rows: PaidLogEntry[]): { images: number; costUsd: number; avgUsd: number } {
  const images = rows.length;
  const costUsd = rows.reduce((s, r) => s + r.costUsd, 0);
  return { images, costUsd, avgUsd: images ? costUsd / images : 0 };
}

export function groupPaid(rows: PaidLogEntry[], by: "team" | "user"): PaidGroupRow[] {
  const map = new Map<string, { key: string; label: string; images: number; costUsd: number }>();
  for (const r of rows) {
    const key = (by === "team" ? r.teamId : r.userId) ?? `sem-${by}`;
    const label = (by === "team" ? r.teamName : r.userEmail) ?? (by === "team" ? "(sem time)" : "(sem usuario)");
    const g = map.get(key) || { key, label, images: 0, costUsd: 0 };
    g.images += 1;
    g.costUsd += r.costUsd;
    map.set(key, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, avgUsd: g.images ? g.costUsd / g.images : 0 }))
    .sort((a, b) => b.costUsd - a.costUsd);
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/paid-image-report.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/paid-image-report.ts tests/paid-image-report.test.ts
git commit -m "feat(lib): agregacoes por time/usuario do ledger de imagens pagas"
```

---

### Task 6: Seção "Imagens pagas (OpenAI)" na aba Uso

**Files:**
- Create: `components/usage/PaidImagesSection.tsx`
- Modify: `app/usage/page.tsx`

**Interfaces:**
- Consumes: `summarizePaid`, `groupPaid`, `PaidLogEntry` (Task 5); `usdToBrl` (`lib/image-cost.ts`); `Panel`, `StatTile`, `Chip`, `Kicker` (`components/hud`); `prisma.paidImageLog` (Task 1); `isAdmin` (`lib/session.ts`).

- [ ] **Step 1: Criar `components/usage/PaidImagesSection.tsx`**

```tsx
import Link from "next/link";
import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import { usdToBrl } from "@/lib/image-cost";
import { groupPaid, summarizePaid, type PaidLogEntry } from "@/lib/paid-image-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const usd = (n: number) => `$${n.toFixed(2)}`;
const brl = (n: number) => `R$${n.toFixed(2).replace(".", ",")}`;

export type PaidRecentRow = {
  id: string;
  createdAt: Date;
  productName: string | null;
  slot: string;
  userEmail: string | null;
  teamName: string | null;
  costUsd: number;
};

// Link estilizado de filtro (view/period). Server component puro: o toggle e
// via querystring, sem JS de cliente.
function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-full border px-3 py-1 text-xs font-semibold"
      style={{
        borderColor: active ? "var(--accent)" : "var(--line)",
        color: active ? "var(--accent)" : "var(--muted)",
        background: active ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "transparent",
      }}
    >
      {children}
    </Link>
  );
}

export function PaidImagesSection({
  logs,
  recent,
  view,
  period,
  rate,
  admin,
}: {
  logs: PaidLogEntry[];
  recent: PaidRecentRow[];
  view: "team" | "user";
  period: number | null;
  rate: number;
  admin: boolean;
}) {
  const summary = summarizePaid(logs);
  const groups = groupPaid(logs, view);
  const q = (v: string, p: string) => `/usage?view=${v}&period=${p}`;
  const periodKey = period === 7 ? "7" : period === 30 ? "30" : "all";

  return (
    <section className="mt-10">
      <Kicker>OPENAI — API PAGA</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Imagens pagas (chave OpenAI)</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Cards de texto (slots 2/3) gerados pela API paga — uma chave por time. Valores estimados por chamada;
        o extrato oficial e a Usage da OpenAI de cada chave.
        {!admin && " Voce esta vendo apenas o seu proprio uso."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <FilterLink href={q("team", periodKey)} active={view === "team"}>Por time</FilterLink>
        <FilterLink href={q("user", periodKey)} active={view === "user"}>Por usuario</FilterLink>
        <span className="mx-2 h-4 w-px" style={{ background: "var(--line)" }} />
        <FilterLink href={q(view, "7")} active={period === 7}>7 dias</FilterLink>
        <FilterLink href={q(view, "30")} active={period === 30}>30 dias</FilterLink>
        <FilterLink href={q(view, "all")} active={period === null}>Tudo</FilterLink>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Imagens pagas" value={fmt(summary.images)} showcase />
        <StatTile label="Gasto total" value={`${usd(summary.costUsd)} · ${brl(usdToBrl(summary.costUsd, rate))}`} showcase accent />
        <StatTile label="Custo medio / imagem" value={`${usd(summary.avgUsd)} · ${brl(usdToBrl(summary.avgUsd, rate))}`} showcase />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel variant="showcase" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>
            {view === "team" ? "Gasto por time" : "Gasto por usuario"}
          </h3>
          {groups.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">{view === "team" ? "Time" : "Usuario"}</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Gasto</th>
                    <th className="pb-2 text-right">Media/img</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {groups.map((g) => (
                    <tr key={g.key}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{g.label}</td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{fmt(g.images)}</td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--ink)" }}>
                        {usd(g.costUsd)} <span style={{ color: "var(--muted)" }}>· {brl(usdToBrl(g.costUsd, rate))}</span>
                      </td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{usd(g.avgUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem paga no periodo.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Ultimas geracoes (30)</h3>
          {recent.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Quando</th>
                    <th className="pb-2">Produto</th>
                    <th className="pb-2">Slot</th>
                    <th className="pb-2">{"Usuario / time"}</th>
                    <th className="pb-2 text-right">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 font-mono text-xs" style={{ color: "var(--muted)" }}>
                        {new Date(r.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.productName || "-"}</td>
                      <td className="py-2"><Chip>{r.slot.replace(/^\d-/, "")}</Chip></td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>
                        {r.userEmail || "-"}{r.teamName ? ` · ${r.teamName}` : ""}
                      </td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--ink)" }}>{usd(r.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma geracao paga no periodo.</p>
          )}
        </Panel>
      </div>
    </section>
  );
}
```

Nota de implementação: conferir a assinatura real de `Chip`/`StatTile` em `components/hud/index.tsx` antes de usar (a page atual usa `<Chip tone=...>` e `<StatTile label value showcase accent>`; se `Chip` exigir `tone`, passar `tone="ok"`).

- [ ] **Step 2: Ligar a seção na page**

Em `app/usage/page.tsx`:

1. Imports novos no topo:

```tsx
import { PaidImagesSection } from "@/components/usage/PaidImagesSection";
```

2. Assinatura da page com `searchParams` (Next 15: é Promise):

```tsx
export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const sp = await searchParams;
  const view: "team" | "user" = sp.view === "user" ? "user" : "team";
  const period: number | null = sp.period === "7" ? 7 : sp.period === "all" ? null : 30;
```

3. Depois do bloco atual de dados do Codex (após `productRows`), buscar o ledger:

```tsx
  // Ledger de imagens PAGAS (OpenAI). Admin ve tudo; operador so as proprias linhas
  // (mesmo criterio de visibilidade do bloco Codex acima).
  const paidWhere = {
    ...(isAdmin(user) ? {} : { userId: user.id }),
    ...(period ? { createdAt: { gte: new Date(Date.now() - period * 86400000) } } : {}),
  };
  const paidLogs = await prisma.paidImageLog.findMany({
    where: paidWhere,
    select: { teamId: true, teamName: true, userId: true, userEmail: true, costUsd: true },
  });
  const paidRecent = await prisma.paidImageLog.findMany({
    where: paidWhere,
    select: { id: true, createdAt: true, productName: true, slot: true, userEmail: true, teamName: true, costUsd: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const rate = Number(process.env.BRL_PER_USD || 5.5);
```

4. Renderizar a seção antes do fechamento do `</AppShell>` (após o Panel "Por produto (top 30)"):

```tsx
      <PaidImagesSection
        logs={paidLogs}
        recent={paidRecent}
        view={view}
        period={period}
        rate={rate}
        admin={isAdmin(user)}
      />
```

5. Ajuste de copy do cabeçalho da página (a página agora cobre os dois mundos):

```tsx
        <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Uso — Codex & OpenAI</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Codex (assinatura, sem custo por imagem) na parte de cima; imagens PAGAS pela API OpenAI (uma chave por time) logo abaixo.
        </p>
```

- [ ] **Step 3: Verificar tipos e suíte**

Run: `npx tsc --noEmit && npx vitest run`
Expected: sem erros; testes passam.

- [ ] **Step 4: Verificação visual no dev server**

Run: `npm run dev` e abrir `http://localhost:3000/usage` logado como admin.
Expected:
- Seção Codex intacta no topo.
- Nova seção "Imagens pagas (chave OpenAI)" com 3 StatTiles, chips de filtro e 2 tabelas.
- `?view=user` alterna a tabela para usuários; `?period=7|30|all` filtra o período; chips ativos destacados.
- Logado como operador: só o próprio uso aparece.
(Sem dados no banco de dev, as tabelas mostram os empty states — validar então com o backfill da Task 4 apontando para um banco com dados.)

- [ ] **Step 5: Commit**

```bash
git add components/usage/PaidImagesSection.tsx app/usage/page.tsx
git commit -m "feat(ui): relatorio de imagens pagas (OpenAI) por time/usuario na aba Uso"
```

---

## Pós-implantação (operacional, fora do código)

1. Parar o worker (ou garantir que ainda não reiniciou após o deploy) e anotar o timestamp do deploy.
2. Deploy com a migração aplicada (`prisma migrate deploy`).
3. Rodar o backfill UMA vez: `npx tsx scripts/backfill-paid-image-log.ts --dry --before <timestamp>` (conferir contagem) e depois sem `--dry` (mantendo `--before`). O corte `--before` impede dupla contagem com linhas que o worker novo já tenha gravado.
4. Reiniciar o worker (`npm run image-worker -- --watch`).

## Fora de escopo (decisões conscientes)

- **Não** migrar os scripts CLI (`report-team.ts`, `report-by-key.ts`, `report-daily.ts`) para ler do ledger — continuam funcionando como estão; podem ser convertidos depois, quando o ledger tiver histórico suficiente.
- **Não** contabilizar os slots fotográficos (1/4): são do robô Codex (assinatura), sem custo por imagem — já cobertos pela seção existente.
- **Não** buscar o custo real na API de Usage da OpenAI: o valor gravado é a estimativa de tabela (`lib/image-cost.ts`), consistente com todo o resto do projeto; a página avisa que o extrato oficial é a Usage da OpenAI.
