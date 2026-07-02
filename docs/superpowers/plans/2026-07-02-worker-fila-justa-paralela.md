# Worker de cards pagos: fila justa por usuário + paralelismo — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development para implementar este plano tarefa-a-tarefa. Os passos usam checkbox (`- [ ]`).

**Goal:** Tornar o worker `scripts/text-image-worker.ts` **paralelo** e **justo por usuário (dono)**, respeitando o rate limit da OpenAI (429 com backoff), sem mudar nada para o operador.

**Architecture:** Um módulo puro `lib/worker-scheduling.ts` com 4 utilitários (round-robin por dono, pool de concorrência, retry com backoff no 429, classificação de erro permanente). O `runCycle` do worker passa a: buscar pendentes (+ dono) → filtrar elegíveis → intercalar por dono → rodar por um pool de `WORKER_CONCURRENCY`. O claim atômico existente garante zero duplicação.

**Tech Stack:** TypeScript, Prisma, Vitest, tsx. Sem novas dependências.

## Global Constraints

- **Unidade de justiça = DONO** (`ProductReview.project.ownerId`); produto sem projeto/dono → raia `"sem-dono"`. FIFO (`createdAt asc`) dentro de cada dono.
- **`WORKER_CONCURRENCY`** padrão **5** (casado com o rate limit atual de 5 img/min, tier 1).
- **429 = transiente:** retry com backoff (respeitando `Retry-After` quando presente); **nunca** pausa o produto. Só 4xx **não-429** pausa (comportamento atual).
- **Sem novas dependências**, sem mudança de schema, de rota, de UI, nem no robô local (slots 1/4).
- **Claim atômico preservado** (`claimSlotDirect`/`releaseSlotDirect`).
- **Contabilidade de custo preservada** (`totalUsd`/`IMAGE_COST_CAP_BRL`).
- `WORKER_CONCURRENCY=1` deve reproduzir o comportamento serial (mantendo a fila justa).

---

## File Structure

- **Create:** `lib/worker-scheduling.ts` — `interleaveByOwner`, `runPool`, `withRateLimitRetry`, `isPermanentError` (puros, testáveis).
- **Create:** `tests/worker-scheduling.test.ts` — testes dos 4 utilitários.
- **Modify:** `lib/openai-image.ts` — capturar `Retry-After` no erro (`err.retryAfter`).
- **Modify:** `scripts/text-image-worker.ts` — ler `WORKER_CONCURRENCY`; buscar o dono; extrair `processProduct`; intercalar por dono + rodar pelo pool; usar `withRateLimitRetry` no `generateOpenAiImage`; tratar 429 como transiente via `isPermanentError`.

---

### Task 1: `interleaveByOwner` + `isPermanentError`

**Files:**
- Create: `lib/worker-scheduling.ts`
- Test: `tests/worker-scheduling.test.ts`

**Interfaces:**
- Produces: `interleaveByOwner<T>(items: T[], ownerOf: (t: T) => string): T[]` — round-robin entre donos, FIFO interno preservado.
- Produces: `isPermanentError(status: number): boolean` — `true` para 4xx exceto 429.

- [ ] **Step 1: Escrever os testes (falhando)**

```ts
// tests/worker-scheduling.test.ts
import { describe, it, expect } from "vitest";
import { interleaveByOwner, isPermanentError } from "@/lib/worker-scheduling";

describe("interleaveByOwner", () => {
  it("intercala por dono, FIFO interno, o pequeno aparece cedo", () => {
    const items = [
      { o: "A", n: 1 }, { o: "A", n: 2 }, { o: "A", n: 3 },
      { o: "B", n: 1 }, { o: "C", n: 1 }, { o: "A", n: 4 }, { o: "B", n: 2 },
    ];
    const out = interleaveByOwner(items, (x) => x.o);
    // lanes: A=[1,2,3,4], B=[1,2], C=[1] -> A1,B1,C1,A2,B2,A3,A4
    expect(out.map((x) => `${x.o}${x.n}`)).toEqual(["A1", "B1", "C1", "A2", "B2", "A3", "A4"]);
    expect(out.findIndex((x) => x.o === "C")).toBe(2); // dono pequeno sai cedo
  });

  it("lista vazia -> vazia; um dono só -> ordem preservada", () => {
    expect(interleaveByOwner([], (x: { o: string }) => x.o)).toEqual([]);
    const one = [{ o: "A", n: 1 }, { o: "A", n: 2 }];
    expect(interleaveByOwner(one, (x) => x.o)).toEqual(one);
  });
});

describe("isPermanentError", () => {
  it("4xx (exceto 429) = permanente; 429/5xx/0 = não", () => {
    expect(isPermanentError(400)).toBe(true);
    expect(isPermanentError(401)).toBe(true);
    expect(isPermanentError(403)).toBe(true);
    expect(isPermanentError(429)).toBe(false);
    expect(isPermanentError(500)).toBe(false);
    expect(isPermanentError(0)).toBe(false);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run tests/worker-scheduling.test.ts` → FAIL (módulo não existe).

- [ ] **Step 3: Implementar**

```ts
// lib/worker-scheduling.ts
// Round-robin entre donos: agrupa preservando ordem de chegada e intercala por
// índice (item 0 de cada dono, depois item 1, ...). FIFO interno preservado.
export function interleaveByOwner<T>(items: T[], ownerOf: (t: T) => string): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = ownerOf(it);
    const g = groups.get(k);
    if (g) g.push(it);
    else groups.set(k, [it]);
  }
  const lanes = [...groups.values()];
  const out: T[] = [];
  let i = 0;
  let remaining = items.length;
  while (remaining > 0) {
    for (const lane of lanes) {
      if (i < lane.length) { out.push(lane[i]); remaining--; }
    }
    i++;
  }
  return out;
}

// 4xx (exceto 429) é erro determinístico -> pausa o produto. 429 é rate limit
// (transiente, backoff) e 5xx/rede é transiente -> retry no próximo ciclo.
export function isPermanentError(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}
```

- [ ] **Step 4: Rodar e ver passar** — `npx vitest run tests/worker-scheduling.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add lib/worker-scheduling.ts tests/worker-scheduling.test.ts && git commit -m "feat(worker): interleaveByOwner + isPermanentError"`

---

### Task 2: `runPool` (pool de concorrência)

**Files:**
- Modify: `lib/worker-scheduling.ts`
- Test: `tests/worker-scheduling.test.ts`

**Interfaces:**
- Produces: `runPool<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<(R | null)[]>` — no máximo `concurrency` em voo; item que lança vira `null` sem derrubar os outros; resolve quando todos terminam.

- [ ] **Step 1: Adicionar testes (falhando)**

```ts
// adicionar em tests/worker-scheduling.test.ts
import { runPool } from "@/lib/worker-scheduling";

describe("runPool", () => {
  it("processa todos e nunca passa da concorrência", async () => {
    let inFlight = 0, maxInFlight = 0;
    const items = Array.from({ length: 10 }, (_, i) => i);
    const res = await runPool(items, 3, async (x) => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
      return x * 2;
    });
    expect(res).toEqual(items.map((x) => x * 2));
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBe(3);
  });

  it("um item que lança vira null e não derruba os outros", async () => {
    const res = await runPool([1, 2, 3, 4, 5], 2, async (x) => {
      if (x === 3) throw new Error("boom");
      return x * 2;
    });
    expect(res).toEqual([2, 4, null, 8, 10]);
  });

  it("concorrência 1 = serial (ordem preservada)", async () => {
    const order: number[] = [];
    await runPool([1, 2, 3], 1, async (x) => { order.push(x); return x; });
    expect(order).toEqual([1, 2, 3]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar** — FAIL (`runPool` não existe).

- [ ] **Step 3: Implementar (append em `lib/worker-scheduling.ts`)**

```ts
// Roda `items` por `worker`, no máximo `concurrency` em paralelo. Preserva a
// posição de cada resultado; um item que lança vira null (não derruba o pool).
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<(R | null)[]> {
  const results: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const runners = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length || 1));
  async function runner(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      try { results[i] = await worker(items[i], i); }
      catch { results[i] = null; }
    }
  }
  await Promise.all(Array.from({ length: runners }, () => runner()));
  return results;
}
```

- [ ] **Step 4: Rodar e ver passar** — PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(worker): runPool (pool de concorrência)"`

---

### Task 3: `withRateLimitRetry` + `Retry-After` no erro da OpenAI

**Files:**
- Modify: `lib/worker-scheduling.ts`
- Modify: `lib/openai-image.ts`
- Test: `tests/worker-scheduling.test.ts`

**Interfaces:**
- Produces: `withRateLimitRetry<R>(fn: () => Promise<R>, opts?: { maxRetries?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> }): Promise<R>` — em erro `status===429`, espera (`retryAfter` do erro em segundos, senão backoff exponencial `baseMs*2^n`) e re-tenta até `maxRetries`; outros erros repropagam na hora.
- Consumes: erro de `generateOpenAiImage` com `.status` e agora `.retryAfter` (string do header, ou null).

- [ ] **Step 1: Adicionar testes (falhando)**

```ts
// adicionar em tests/worker-scheduling.test.ts
import { withRateLimitRetry } from "@/lib/worker-scheduling";

const rate = (retryAfter?: string) => { const e: any = new Error("rate"); e.status = 429; if (retryAfter) e.retryAfter = retryAfter; return e; };

describe("withRateLimitRetry", () => {
  it("re-tenta no 429 com backoff exponencial e retorna ok", async () => {
    let calls = 0; const sleeps: number[] = [];
    const r = await withRateLimitRetry(
      async () => { calls++; if (calls < 3) throw rate(); return "ok"; },
      { baseMs: 1000, sleep: async (ms) => { sleeps.push(ms); } }
    );
    expect(r).toBe("ok");
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 2000]); // 2^0, 2^1
  });

  it("respeita Retry-After (segundos) quando presente", async () => {
    const sleeps: number[] = [];
    const r = await withRateLimitRetry(
      (() => { let c = 0; return async () => { c++; if (c < 2) throw rate("5"); return "ok"; }; })(),
      { baseMs: 1000, sleep: async (ms) => { sleeps.push(ms); } }
    );
    expect(r).toBe("ok");
    expect(sleeps).toEqual([5000]);
  });

  it("erro não-429 repropaga na hora (sem retry)", async () => {
    let calls = 0;
    const bad = async () => { calls++; const e: any = new Error("bad"); e.status = 400; throw e; };
    await expect(withRateLimitRetry(bad, { sleep: async () => {} })).rejects.toThrow("bad");
    expect(calls).toBe(1);
  });

  it("desiste após maxRetries (repropaga o 429)", async () => {
    let calls = 0;
    await expect(
      withRateLimitRetry(async () => { calls++; throw rate(); }, { maxRetries: 2, baseMs: 1, sleep: async () => {} })
    ).rejects.toThrow("rate");
    expect(calls).toBe(3); // 1 + 2 retries
  });
});
```

- [ ] **Step 2: Rodar e ver falhar** — FAIL.

- [ ] **Step 3: Implementar `withRateLimitRetry` (append em `lib/worker-scheduling.ts`)**

```ts
// Retry só para rate limit (429): espera Retry-After (segundos) se vier, senão
// backoff exponencial, até maxRetries. Qualquer outro erro repropaga na hora.
export async function withRateLimitRetry<R>(
  fn: () => Promise<R>,
  opts: { maxRetries?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<R> {
  const maxRetries = opts.maxRetries ?? 3;
  const baseMs = opts.baseMs ?? 2000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (e: unknown) {
      const status = Number((e as { status?: number })?.status) || 0;
      if (status !== 429 || attempt >= maxRetries) throw e;
      const retryAfterRaw = (e as { retryAfter?: string | null })?.retryAfter;
      const retryAfterSec = Number(retryAfterRaw);
      const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : baseMs * Math.pow(2, attempt);
      await sleep(waitMs);
      attempt++;
    }
  }
}
```

- [ ] **Step 4: Capturar `Retry-After` em `lib/openai-image.ts`**

No bloco `if (!res.ok)` (por volta da linha 58), adicionar a linha do `retryAfter`:

```ts
  if (!res.ok) {
    const err: any = new Error(json?.error?.message || `Erro OpenAI ${res.status}`);
    err.status = res.status;
    err.code = json?.error?.code || json?.error?.type || null;
    err.retryAfter = res.headers.get("retry-after"); // <-- novo (string ou null)
    throw err;
  }
```

- [ ] **Step 5: Rodar e ver passar** — `npx vitest run tests/worker-scheduling.test.ts` → PASS; `npx tsc --noEmit` limpo.

- [ ] **Step 6: Commit** — `git commit -m "feat(worker): withRateLimitRetry + Retry-After no erro da OpenAI"`

---

### Task 4: Ligar no worker (`text-image-worker.ts`)

**Files:**
- Modify: `scripts/text-image-worker.ts`

**Interfaces:**
- Consumes: `interleaveByOwner`, `runPool`, `withRateLimitRetry`, `isPermanentError` de `@/lib/worker-scheduling` (mas o worker importa por caminho relativo `../lib/worker-scheduling`, seguindo o padrão do arquivo).

**Contexto:** hoje `runCycle` faz `findMany` + `for` serial. A mudança: (a) trazer o dono no `findMany`; (b) extrair o corpo do `for` numa função `processProduct(product) → { usd }`; (c) montar a lista elegível, `interleaveByOwner` por dono, e `runPool` com a concorrência; (d) envolver o `generateOpenAiImage` em `withRateLimitRetry`; (e) trocar a classificação `is4xx` por `isPermanentError` (429 deixa de pausar o produto).

- [ ] **Step 1: Concorrência + import**

Adicionar o import (junto aos outros de `../lib/...`):
```ts
import { interleaveByOwner, runPool, withRateLimitRetry, isPermanentError } from "../lib/worker-scheduling";
```
E a env (perto das outras consts de env, ~linha 54):
```ts
const concurrency = Math.max(1, Number(process.env.WORKER_CONCURRENCY || 5));
```

- [ ] **Step 2: Trazer o dono no `findMany`**

No `prisma.productReview.findMany` de `runCycle`, adicionar ao `include`:
```ts
      project: { select: { ownerId: true } },
```
(mantendo `candidates`, `decisions`, `aiGenerations`, `images` como estão).

- [ ] **Step 3: Extrair `processProduct`**

Mover TODO o corpo atual do `for (const product of products)` para uma função `async function processProduct(product): Promise<{ usd: number }>`, com estas mudanças:
- Cada `continue` de elegibilidade (`ownImages`/`pendingTextSlots`/`hasDescription`/`referenceUrl`) vira `return { usd: 0 }`.
- Um acumulador local `let usd = 0;` soma o custo de cada slot (no lugar do `totalUsd += usd` global); ao final, `return { usd }`.
- A chamada da OpenAI passa a usar o retry:
```ts
        const result = await withRateLimitRetry(() => generateOpenAiImage({
          apiKey: billingKey, baseUrl: billingBaseUrl, model, quality, prompt, referenceUrl,
        }));
```
- No `catch` do slot, trocar a classificação:
```ts
        const status = Number(err?.status) || 0;
        if (isPermanentError(status)) {
          // ... (mesmo bloco de hoje: pausa o produto, imageGenApproved=false, break)
        }
        // 429 esgotado / 5xx / rede: transiente -> libera e re-tenta no próximo ciclo
        await releaseSlotDirect(product.id, slot); // se ainda não liberado
        console.error(`    ✗ ${slot}: ${message}`);
```
  (Obs.: o `releaseSlotDirect` já é chamado no início do `catch` atual — manter uma liberação só; não duplicar.)

- [ ] **Step 4: `runCycle` monta ordem justa + pool**

Substituir o `for` serial por:
```ts
  // Elegibilidade barata primeiro (evita encher o pool de no-ops).
  const eligible = products.filter((p) => {
    if (fromJsonString<string[]>(p.ownImages, []).some((u) => typeof u === "string" && u.trim())) return false;
    return pendingTextSlots(p.images, now).length > 0;
  });
  const ownerOf = (p: typeof eligible[number]) => p.project?.ownerId ?? "sem-dono";
  const ordered = interleaveByOwner(eligible, ownerOf);
  const limited = limit > 0 ? ordered.slice(0, limit) : ordered;

  const outcomes = await runPool(limited, concurrency, (p) => processProduct(p));
  const totalUsd = outcomes.reduce((s, o) => s + (o?.usd ?? 0), 0);
```
(As checagens mais caras — `hasDescription`, `referenceUrl` — continuam dentro de `processProduct`, retornando `{ usd: 0 }` quando falham.)

- [ ] **Step 5: Atualizar o log do modo watch e o comentário de envs**

- No comentário do topo (envs), adicionar `WORKER_CONCURRENCY (5)`.
- No log de início do `--watch`, incluir a concorrência: `... Modelo ${model}/${quality} (modo ${textCardMode}), concorrência ${concurrency}. ...`.

- [ ] **Step 6: Verificar tsc + testes + dry-run**

```bash
npx tsc --noEmit           # limpo
npm test                   # tudo verde (inclui worker-scheduling)
npx tsx scripts/text-image-worker.ts --dry --limit 5   # lista sem gerar (não deve quebrar)
```
Expected: tsc limpo; suite verde; `--dry` roda sem erro (com ou sem pendentes).

- [ ] **Step 7: Commit** — `git commit -m "feat(worker): fila justa por dono + pool de concorrência + 429 com backoff"`

---

## Validação final (após todas as tasks)

- `npx tsc --noEmit` limpo; `npm test` verde.
- `WORKER_CONCURRENCY=1` → comportamento serial preservado (fila ainda justa).
- Revisão whole-branch (subagent-driven-development) antes do merge.
- Deploy: rebuild do worker no EasyPanel; setar `WORKER_CONCURRENCY=5` (opcional; é o padrão). Sem novas deps, sem mudança de schema/UI.
