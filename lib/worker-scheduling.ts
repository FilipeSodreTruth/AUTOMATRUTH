// Utilitários puros de orquestração do worker de cards pagos (fila justa +
// paralelismo + backoff no rate limit). Sem I/O, testáveis isoladamente.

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

// Espaça chamadas para no máximo `perMinute` por minuto (1 a cada 60/perMinute
// segundos). Diferente da CONCORRÊNCIA (quantas em voo), isto controla o RITMO —
// casa com o rate limit "N imagens/min" da OpenAI, evitando burst -> 429.
// perMinute <= 0 desliga o ritmo (no-op). `now`/`sleep` injetáveis p/ teste.
export function createRateLimiter(
  perMinute: number,
  deps: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}
): () => Promise<void> {
  if (!(perMinute > 0)) return async () => {};
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const minIntervalMs = 60_000 / perMinute;
  let nextAt = 0;
  return async () => {
    const t = now();
    const wait = Math.max(0, nextAt - t);
    nextAt = Math.max(t, nextAt) + minIntervalMs;
    if (wait > 0) await sleep(wait);
  };
}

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

// A foto do worker e PAGA: produto de conta cliente fora de "ativa" (grace ou
// bloqueada) nao pode gerar. Separa os dois grupos com o estado ja resolvido
// (1 lookup por CONTA por ciclo, feito pelo chamador). Projeto interno (sem
// conta) nunca e bloqueado aqui.
export function splitByClientAccountState<T>(
  items: T[],
  accountOf: (t: T) => string | null | undefined,
  isActive: (accountId: string) => boolean
): { generatable: T[]; blocked: T[] } {
  const generatable: T[] = [];
  const blocked: T[] = [];
  for (const item of items) {
    const accountId = accountOf(item);
    if (!accountId || isActive(accountId)) generatable.push(item);
    else blocked.push(item);
  }
  return { generatable, blocked };
}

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

// 429 de COTA (conta sem creditos / teto de gasto) NAO e rate limit: retry
// nunca resolve e o produto ficava "gerando" em silencio para sempre (incidente
// 2026-08-12, fila do Toni Suprimentos parada por dias sem aviso). A OpenAI usa
// 429 tanto para rate limit quanto para insufficient_quota, entao o desempate e
// pela mensagem; o hard limit mensal vem como 400 e entra aqui pela mesma razao
// (mensagem de billing merece aviso melhor que o generico "erro permanente").
export function isQuotaExhaustedError(status: number, message: string): boolean {
  if (status !== 429 && status !== 400) return false;
  return /insufficient_quota|no credits remaining|exceeded your current quota|billing hard limit/i.test(message);
}
