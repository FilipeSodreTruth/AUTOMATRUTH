import { describe, it, expect } from "vitest";
import { interleaveByOwner, isPermanentError, isQuotaExhaustedError, runPool, withRateLimitRetry, createRateLimiter, partitionByTeam, planTeamLanes, splitByClientAccountState } from "@/lib/worker-scheduling";
import type { TeamLite } from "@/lib/worker-scheduling";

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

  it("concorrência 1 = serial (ordem preservada, 1 em voo)", async () => {
    const order: number[] = [];
    let inFlight = 0, maxInFlight = 0;
    await runPool([1, 2, 3], 1, async (x) => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      order.push(x);
      return x;
    });
    expect(order).toEqual([1, 2, 3]);
    expect(maxInFlight).toBe(1);
  });
});

describe("createRateLimiter", () => {
  it("espaça as chamadas em 60/perMinute segundos", async () => {
    let t = 1000; const sleeps: number[] = [];
    const limit = createRateLimiter(5, { now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } });
    await limit(); // 1ª: sem espera (nextAt = 1000 + 12000)
    await limit(); // 2ª: espera 12000ms (60000/5)
    await limit(); // 3ª: mais 12000ms
    expect(sleeps).toEqual([12000, 12000]);
  });

  it("perMinute <= 0 desliga o ritmo (no-op)", async () => {
    const sleeps: number[] = [];
    const limit = createRateLimiter(0, { now: () => 0, sleep: async (ms) => { sleeps.push(ms); } });
    await limit(); await limit();
    expect(sleeps).toEqual([]);
  });
});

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

// Foto do worker e paga: produto de conta cliente fora de "ativa" nao pode
// gerar. Projeto interno (sem conta) nunca e afetado.
describe("splitByClientAccountState", () => {
  const items = [
    { id: "interno1", acc: null },
    { id: "ativa1", acc: "A" },
    { id: "grace1", acc: "G" },
    { id: "bloqueada1", acc: "B" },
    { id: "ativa2", acc: "A" },
  ];
  const ativas = new Set(["A"]);

  it("separa produtos de conta fora de ativa, mantendo internos e ativos", () => {
    const { generatable, blocked } = splitByClientAccountState(items, (x) => x.acc, (id) => ativas.has(id));
    expect(generatable.map((x) => x.id)).toEqual(["interno1", "ativa1", "ativa2"]);
    expect(blocked.map((x) => x.id)).toEqual(["grace1", "bloqueada1"]);
  });

  it("sem conta cliente nenhuma: nada e bloqueado", () => {
    const internos = [{ id: "a", acc: null }, { id: "b", acc: undefined }];
    const { generatable, blocked } = splitByClientAccountState(internos, (x) => x.acc, () => false);
    expect(generatable.map((x) => x.id)).toEqual(["a", "b"]);
    expect(blocked).toEqual([]);
  });

  it("lista vazia -> listas vazias", () => {
    const { generatable, blocked } = splitByClientAccountState([], (x: { acc: string | null }) => x.acc, () => true);
    expect(generatable).toEqual([]);
    expect(blocked).toEqual([]);
  });
});

describe("isQuotaExhaustedError", () => {
  it("429 sem creditos / insufficient_quota: e cota (retry nunca resolve)", () => {
    expect(isQuotaExhaustedError(429, "You have no credits remaining. Add credits to continue using the API.")).toBe(true);
    expect(isQuotaExhaustedError(429, "You exceeded your current quota, please check your plan and billing details. code insufficient_quota")).toBe(true);
  });
  it("400 de billing hard limit tambem e cota (mensagem melhor que o generico 4xx)", () => {
    expect(isQuotaExhaustedError(400, "Billing hard limit has been reached.")).toBe(true);
  });
  it("rate limit de verdade NAO e cota (esse sim re-tenta)", () => {
    expect(isQuotaExhaustedError(429, "Rate limit reached for gpt-image-1.5, please retry after 12s")).toBe(false);
  });
  it("5xx/rede nao e cota", () => {
    expect(isQuotaExhaustedError(500, "internal error")).toBe(false);
    expect(isQuotaExhaustedError(0, "fetch failed")).toBe(false);
  });
});
