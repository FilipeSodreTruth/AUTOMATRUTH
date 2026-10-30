import { PHOTOGRAPHIC_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
import { BRT_MS } from "@/lib/semana";

// Slots gerados pelo robo LOCAL (Codex, R$0) - os unicos com tokensTotal
// preenchido. 2/3 (cards de texto) vem do worker pago e nao entram aqui.
export const ROBOT_SLOTS: string[] = [...PHOTOGRAPHIC_SLOTS, ...REFERENCE_SLOTS];

const CRITICO = 85;
const ATENCAO = 60;

export type CodexUsageEstado = "ok" | "atencao" | "critico";

export type CodexUsageRow = {
  id: string;
  email: string;
  planType: string | null;
  primaryPercent: number | null;
  primaryWindowMin: number | null;
  primaryResetsAt: Date | null;
  snapshotExpirado: boolean;
  updatedAt: Date;
  estado: CodexUsageEstado;
};

// So entra linha com conta Codex REAL confirmada pelo robo (readCodexAccountIdentity
// leu o email de verdade em auth.json - id ja e esse email). Ate 2026-09-04 linha
// sem identidade real ainda aparecia com o login do app como fallback ("palpite") -
// o dono confirmou que isso so confundia (parecia conta Codex de verdade sem ser) e
// pediu pra tirar: time inteiro so usa 5 contas Codex reais, entao uma linha sem
// email ainda nao tem informacao nenhuma de valor pra mostrar - fica de fora ate o
// robo daquela pessoa ser reaberto e mandar a identidade real.
export function buildCodexUsageRows(
  usages: Array<{
    id: string;
    planType: string | null;
    primaryPercent: number | null;
    primaryWindowMin: number | null;
    primaryResetsAt: Date | null;
    secondaryPercent?: number | null;
    secondaryWindowMin?: number | null;
    secondaryResetsAt?: Date | null;
    updatedAt: Date;
  }>,
  now = new Date(),
): CodexUsageRow[] {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return usages
    .filter((u) => EMAIL_RE.test(u.id))
    .map((u): CodexUsageRow => {
      const limits = [
        { percent: u.primaryPercent, windowMin: u.primaryWindowMin, resetsAt: u.primaryResetsAt },
        { percent: u.secondaryPercent ?? null, windowMin: u.secondaryWindowMin ?? null, resetsAt: u.secondaryResetsAt ?? null },
      ];
      const weekly = limits
        .filter((limit) => (limit.windowMin || 0) >= 10080)
        .sort((a, b) => (a.windowMin || 0) - (b.windowMin || 0))[0];
      const selected = weekly || limits[0];
      let percent = selected.percent;
      let resetsAt = selected.resetsAt;
      let snapshotExpirado = false;
      if (resetsAt && resetsAt.getTime() <= now.getTime()) {
        // O percentual pertence à janela que acabou. Não o apresentamos como
        // consumo da semana nova; mostramos estado ok até chegar leitura atual.
        snapshotExpirado = true;
        percent = null;
        const durationMs = (selected.windowMin || 0) * 60_000;
        if (durationMs > 0) {
          const periods = Math.floor((now.getTime() - resetsAt.getTime()) / durationMs) + 1;
          resetsAt = new Date(resetsAt.getTime() + periods * durationMs);
        }
      }
      const pct = percent ?? 0;
      const estado: CodexUsageEstado = pct >= CRITICO ? "critico" : pct >= ATENCAO ? "atencao" : "ok";
      return {
        id: u.id,
        email: u.id,
        planType: u.planType,
        primaryPercent: percent,
        primaryWindowMin: selected.windowMin,
        primaryResetsAt: resetsAt,
        snapshotExpirado,
        updatedAt: u.updatedAt,
        estado,
      };
    })
    .sort((a, b) => (b.primaryPercent ?? 0) - (a.primaryPercent ?? 0));
}

export type ProjectSpendRow = {
  projectId: string;
  projectName: string;
  ownerLabel: string;
  imagens: number;
  tokens: number;
  // Conta(s) Codex REAL que geraram essas imagens (ProductImage.codexAccountEmail).
  // Mais de uma quando o dono rodou o robo em maquinas/logins diferentes no periodo.
  // Vazio = nenhuma imagem trouxe essa info ainda (robo antigo).
  codexAccounts: string[];
};

export type OwnerSpendRow = {
  ownerLabel: string;
  imagens: number;
  tokens: number;
  pct: number;
  codexAccounts: string[];
};

// "Quem esta gastando" por DONO DE PROJETO, nao por login do Codex. Diferente
// de CodexUsageRow (que precisa de todo mundo logar com conta Codex propria
// pra separar direito), isto funciona com o dado que ja existe hoje: cada
// imagem sabe o projeto, cada projeto tem um dono. E so um indicio (quem
// gerou fisicamente pode nao ser o dono), mas na pratica do time cada um roda
// o robo no proprio projeto - e o pedido do dono, 2026-09-03: "quero saber
// quem esta gastando" sem precisar deslogar ninguem primeiro.
export function buildProjectSpend(
  rows: Array<{
    tokensTotal: number | null;
    codexAccountEmail?: string | null;
    productReview: { project: { id: string; name: string; ownerId: string } | null } | null;
  }>,
  owners: Map<string, { name: string | null; email: string | null }>
): { porProjeto: ProjectSpendRow[]; porDono: OwnerSpendRow[] } {
  const porProjetoMap = new Map<string, ProjectSpendRow>();
  const porProjetoContas = new Map<string, Set<string>>();
  const porDonoMap = new Map<string, { imagens: number; tokens: number }>();
  const porDonoContas = new Map<string, Set<string>>();
  let totalTokens = 0;

  for (const r of rows) {
    const p = r.productReview?.project;
    const projectId = p?.id || "(sem projeto)";
    const projectName = p?.name || "(sem projeto)";
    const owner = p?.ownerId ? owners.get(p.ownerId) : null;
    const ownerLabel = owner?.name || owner?.email || (p?.ownerId ?? "?");
    const tokens = r.tokensTotal || 0;
    const conta = r.codexAccountEmail || null;

    const proj = porProjetoMap.get(projectId) ?? { projectId, projectName, ownerLabel, imagens: 0, tokens: 0, codexAccounts: [] };
    proj.imagens += 1;
    proj.tokens += tokens;
    porProjetoMap.set(projectId, proj);
    if (conta) (porProjetoContas.get(projectId) ?? porProjetoContas.set(projectId, new Set()).get(projectId)!).add(conta);

    const dono = porDonoMap.get(ownerLabel) ?? { imagens: 0, tokens: 0 };
    dono.imagens += 1;
    dono.tokens += tokens;
    porDonoMap.set(ownerLabel, dono);
    if (conta) (porDonoContas.get(ownerLabel) ?? porDonoContas.set(ownerLabel, new Set()).get(ownerLabel)!).add(conta);

    totalTokens += tokens;
  }

  const porProjeto = [...porProjetoMap.values()]
    .map((p) => ({ ...p, codexAccounts: [...(porProjetoContas.get(p.projectId) ?? [])].sort() }))
    .sort((a, b) => b.tokens - a.tokens);
  const porDono = [...porDonoMap.entries()]
    .map(([ownerLabel, d]) => ({
      ownerLabel,
      imagens: d.imagens,
      tokens: d.tokens,
      pct: totalTokens ? (d.tokens / totalTokens) * 100 : 0,
      codexAccounts: [...(porDonoContas.get(ownerLabel) ?? [])].sort(),
    }))
    .sort((a, b) => b.tokens - a.tokens);

  return { porProjeto, porDono };
}

export type CodexDailyVolume = { day: string; imagens: number; tokens: number };

export type CodexWeeklyOperatorSpend = {
  operatorId: string | null;
  operatorLabel: string;
  codexAccountEmail: string | null;
  execucoes: number;
  imagens: number;
  tokens: number;
  weeklyUsedPercent: number | null;
  observedAt: Date | null;
};

// Uma geração deixa o ID do usuário autenticado no token do robô. Os tokens
// vêm da sessão daquela foto; o percentual é o snapshot da conta compartilhada.
// Usa a janela de 7 dias ancorada no reset informado pelo Codex, com fallback
// para últimos 7 dias quando o snapshot não trouxe reset semanal.
export function buildCodexWeeklyOperatorSpend(
  rows: Array<{
    operatorUserId: string | null;
    codexAccountEmail: string | null;
    generatedImage: boolean;
    tokensTotal: number | null;
    weeklyUsedPercent: number | null;
    weeklyWindowMin: number | null;
    weeklyResetsAt: Date | null;
    createdAt: Date;
  }>,
  users: Map<string, { name: string | null; email: string | null }>,
  now = new Date(),
): { rows: CodexWeeklyOperatorSpend[]; imagens: number; tokens: number } {
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const latestReset = new Map<string, Date>();
  for (const row of rows) {
    const account = row.codexAccountEmail?.toLowerCase();
    const reset = row.weeklyResetsAt;
    if (!account || !reset || (row.weeklyWindowMin || 0) < 10080) continue;
    const previous = latestReset.get(account);
    if (!previous || reset > previous) latestReset.set(account, reset);
  }

  const windowByAccount = new Map<string, { start: number; end: number }>();
  for (const [account, reset] of latestReset) {
    let end = reset.getTime();
    if (end <= now.getTime()) end += Math.ceil((now.getTime() - end + 1) / WEEK_MS) * WEEK_MS;
    windowByAccount.set(account, { start: end - WEEK_MS, end });
  }

  const sinceFallback = now.getTime() - WEEK_MS;
  const groups = new Map<string, CodexWeeklyOperatorSpend>();
  for (const row of rows) {
    const account = row.codexAccountEmail?.toLowerCase() || null;
    const window = account ? windowByAccount.get(account) : null;
    const active = window
      ? row.createdAt.getTime() >= window.start && row.createdAt.getTime() < window.end
      : row.createdAt.getTime() >= sinceFallback && row.createdAt.getTime() <= now.getTime();
    if (!active) continue;

    const operatorId = row.operatorUserId || null;
    const key = `${operatorId || "(sem operador)"}\u0000${account || "(sem conta)"}`;
    const user = operatorId ? users.get(operatorId) : null;
    const operatorLabel = user?.name || user?.email || operatorId || "Operador não identificado";
    const entry = groups.get(key) ?? {
      operatorId,
      operatorLabel,
      codexAccountEmail: account,
      execucoes: 0,
      imagens: 0,
      tokens: 0,
      weeklyUsedPercent: null,
      observedAt: null,
    };
    entry.execucoes += 1;
    if (row.generatedImage) entry.imagens += 1;
    entry.tokens += row.tokensTotal || 0;
    if (row.weeklyUsedPercent !== null && (!entry.observedAt || row.createdAt > entry.observedAt)) {
      entry.weeklyUsedPercent = row.weeklyUsedPercent;
      entry.observedAt = row.createdAt;
    }
    groups.set(key, entry);
  }

  const result = [...groups.values()].sort((a, b) => b.tokens - a.tokens);
  return {
    rows: result,
    imagens: result.reduce((sum, row) => sum + row.imagens, 0),
    tokens: result.reduce((sum, row) => sum + row.tokens, 0),
  };
}

// Volume de imagens/tokens gerados pelo robo POR DIA (org inteira, todas as
// contas Codex somadas) - contexto de "por que a % subiu tanto", ja que o
// snapshot de limite por conta nao guarda historico, so o ultimo valor.
export function buildDailyVolume(
  rows: Array<{ updatedAt: Date; tokensTotal: number | null; generatedImage?: boolean }>
): CodexDailyVolume[] {
  const byDay = new Map<string, CodexDailyVolume>();
  for (const r of rows) {
    // Dia de CALENDARIO no fuso de Brasilia, nao UTC - senao "hoje" comeca as
    // 21h (BRT_MS, ver lib/semana.ts), como em bucketKeyBrt (lib/paid-image-report.ts).
    const day = new Date(r.updatedAt.getTime() - BRT_MS).toISOString().slice(0, 10);
    const entry = byDay.get(day) ?? { day, imagens: 0, tokens: 0 };
    if (r.generatedImage !== false) entry.imagens += 1;
    entry.tokens += r.tokensTotal || 0;
    byDay.set(day, entry);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
