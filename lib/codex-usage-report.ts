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
    updatedAt: Date;
  }>
): CodexUsageRow[] {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return usages
    .filter((u) => EMAIL_RE.test(u.id))
    .map((u): CodexUsageRow => {
      const pct = u.primaryPercent ?? 0;
      const estado: CodexUsageEstado = pct >= CRITICO ? "critico" : pct >= ATENCAO ? "atencao" : "ok";
      return {
        id: u.id,
        email: u.id,
        planType: u.planType,
        primaryPercent: u.primaryPercent,
        primaryWindowMin: u.primaryWindowMin,
        primaryResetsAt: u.primaryResetsAt,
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

export type RobotQuotaSpendRow = {
  operatorLabel: string;
  account: string;
  imagens: number;
  tokens: number;
  weeklyDeltaPercent: number | null;
  accountPercent: number | null;
  resetsAt: Date | null;
  lastSeenAt: Date;
};

// Soma as diferencas observadas entre requisicoes da mesma conta e janela
// semanal. O snapshot atual continua sendo da conta inteira; a soma de delta
// por operador e uma atribuicao do intervalo observado, nao uso isolado quando
// outras pessoas tambem usam a conta entre leituras.
export function buildRobotQuotaSpend(
  rows: Array<{
    operatorId: string | null;
    operatorEmail: string | null;
    codexAccountEmail: string | null;
    tokensTotal: number;
    secondaryPercent: number | null;
    secondaryDeltaPercent: number | null;
    secondaryResetsAt: Date | null;
    createdAt: Date;
  }>,
  now = new Date()
): RobotQuotaSpendRow[] {
  const grouped = new Map<string, RobotQuotaSpendRow>();
  for (const row of rows) {
    if (row.secondaryResetsAt && row.secondaryResetsAt <= now) continue;
    const operatorLabel = row.operatorEmail || row.operatorId || "Operador desconhecido";
    const account = row.codexAccountEmail || "Conta Codex não identificada";
    const key = [operatorLabel, account, row.secondaryResetsAt?.toISOString() || "sem-janela"].join("|");
    const current = grouped.get(key) ?? {
      operatorLabel,
      account,
      imagens: 0,
      tokens: 0,
      weeklyDeltaPercent: null,
      accountPercent: null,
      resetsAt: row.secondaryResetsAt,
      lastSeenAt: row.createdAt,
    };
    current.imagens += 1;
    current.tokens += row.tokensTotal;
    if (row.secondaryDeltaPercent !== null) {
      current.weeklyDeltaPercent = (current.weeklyDeltaPercent ?? 0) + row.secondaryDeltaPercent;
    }
    if (row.createdAt >= current.lastSeenAt) {
      current.lastSeenAt = row.createdAt;
      current.accountPercent = row.secondaryPercent;
    }
    grouped.set(key, current);
  }
  return [...grouped.values()].sort((a, b) => b.tokens - a.tokens);
}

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

// Volume de imagens/tokens gerados pelo robo POR DIA (org inteira, todas as
// contas Codex somadas) - contexto de "por que a % subiu tanto", ja que o
// snapshot de limite por conta nao guarda historico, so o ultimo valor.
export function buildDailyVolume(
  rows: Array<{ updatedAt: Date; tokensTotal: number | null }>
): CodexDailyVolume[] {
  const byDay = new Map<string, CodexDailyVolume>();
  for (const r of rows) {
    // Dia de CALENDARIO no fuso de Brasilia, nao UTC - senao "hoje" comeca as
    // 21h (BRT_MS, ver lib/semana.ts), como em bucketKeyBrt (lib/paid-image-report.ts).
    const day = new Date(r.updatedAt.getTime() - BRT_MS).toISOString().slice(0, 10);
    const entry = byDay.get(day) ?? { day, imagens: 0, tokens: 0 };
    entry.imagens += 1;
    entry.tokens += r.tokensTotal || 0;
    byDay.set(day, entry);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
