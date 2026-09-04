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
  // true = id e o email REAL da conta Codex/ChatGPT (robo atualizado, ver
  // readCodexAccountIdentity em scripts/codex-image-lib.mjs). false = ainda e o
  // login do APP de quem gerou o token do robo (robo antigo, nao mandou a
  // identidade real ainda) - pode ser uma entre varias pessoas que, na
  // verdade, compartilham a MESMA conta Codex sem o app saber disso.
  identidadeReal: boolean;
  // So preenchido quando VEM DO ROBO (readCodexAccountIdentity, o robo leu o
  // auth.json de verdade) - nunca deduzido/adivinhado. Null quando identidadeReal
  // e false: nesse caso NAO existe conta Codex confirmada pra esta linha ainda.
  email: string | null;
  // Fallback so pra CONTATAR quem precisa atualizar o robo - e o login do APP
  // (quem gerou o token), NUNCA a conta Codex. Pedido do dono, 2026-09-04: pode
  // aparecer email novo que a gente nao esperava, contanto que venha do robo -
  // o que nao pode e este campo aqui ser confundido com uma conta real.
  appLoginEmail: string | null;
  planType: string | null;
  primaryPercent: number | null;
  primaryWindowMin: number | null;
  primaryResetsAt: Date | null;
  updatedAt: Date;
  estado: CodexUsageEstado;
};

// Ate 2026-09-03 tentamos ADIVINHAR quais logins do app compartilham a mesma
// conta Codex por coincidencia de resetsAt (mesma janela = provavel mesma
// assinatura). O dono confirmou que deu ERRADO: agrupou gente que nao
// compartilha e deixou de fora gente que compartilha. Substituido pela
// identidade REAL que o robo agora le direto do auth.json do Codex (email da
// conta ChatGPT logada) - sem mais heuristica, uma linha SO agora e uma
// pessoa/login do app ate ela rodar o robo atualizado, que da em diante fica a
// conta REAL (varias pessoas que compartilham convergem pra MESMA linha
// sozinhas, sem o codigo ter que adivinhar nada).
export function buildCodexUsageRows(
  usages: Array<{
    id: string;
    planType: string | null;
    primaryPercent: number | null;
    primaryWindowMin: number | null;
    primaryResetsAt: Date | null;
    updatedAt: Date;
  }>,
  users: Map<string, { email: string | null }>
): CodexUsageRow[] {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return usages
    .map((u): CodexUsageRow => {
      const pct = u.primaryPercent ?? 0;
      const estado: CodexUsageEstado = pct >= CRITICO ? "critico" : pct >= ATENCAO ? "atencao" : "ok";
      const identidadeReal = EMAIL_RE.test(u.id);
      const user = users.get(u.id);
      return {
        id: u.id,
        identidadeReal,
        email: identidadeReal ? u.id : null,
        appLoginEmail: identidadeReal ? null : (user?.email ?? null),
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
