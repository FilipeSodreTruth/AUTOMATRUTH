import { PHOTOGRAPHIC_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";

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
  name: string | null;
  email: string | null;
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
  users: Map<string, { name: string | null; email: string | null }>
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
        name: identidadeReal ? null : (user?.name ?? null),
        email: identidadeReal ? u.id : (user?.email ?? null),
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

export type CodexDailyVolume = { day: string; imagens: number; tokens: number };

// Volume de imagens/tokens gerados pelo robo POR DIA (org inteira, todas as
// contas Codex somadas) - contexto de "por que a % subiu tanto", ja que o
// snapshot de limite por conta nao guarda historico, so o ultimo valor.
export function buildDailyVolume(
  rows: Array<{ updatedAt: Date; tokensTotal: number | null }>
): CodexDailyVolume[] {
  const byDay = new Map<string, CodexDailyVolume>();
  for (const r of rows) {
    const day = r.updatedAt.toISOString().slice(0, 10);
    const entry = byDay.get(day) ?? { day, imagens: 0, tokens: 0 };
    entry.imagens += 1;
    entry.tokens += r.tokensTotal || 0;
    byDay.set(day, entry);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
