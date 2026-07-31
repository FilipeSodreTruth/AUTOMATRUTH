// Estado comercial de uma conta CLIENTE, DERIVADO dos ledgers - nada e
// armazenado, entao nenhum job precisa "desativar" conta: no dia seguinte ao
// limite ela ja calcula "grace"/"bloqueada" sozinha. Funcao PURA (sem Prisma)
// para pagina, rotas e testes usarem a MESMA regra.

export const GRACE_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;

export type GrantLite = { credits: number; accessDays: number; createdAt: Date };
export type AccountState = "ativa" | "grace" | "bloqueada";

export type AccountStatus = {
  state: AccountState;
  totalCredits: number;
  consumed: number;
  balance: number;            // clampado em 0 (overshoot nao fica negativo na UI)
  validUntil: Date | null;    // ultimo grant + accessDays; null = nunca teve grant
  limitReachedAt: Date | null; // o que acabou PRIMEIRO (prazo ou saldo)
  graceUntil: Date | null;
};

export function computeAccountStatus(input: {
  grants: GrantLite[];
  consumed: number;
  lastConsumptionAt: Date | null;
  suspendedAt: Date | null;
  now?: Date;
}): AccountStatus {
  const now = input.now ?? new Date();
  const totalCredits = input.grants.reduce((sum, g) => sum + g.credits, 0);
  const balance = Math.max(0, totalCredits - input.consumed);

  const lastGrant = input.grants.reduce<GrantLite | null>(
    (best, g) => (!best || g.createdAt > best.createdAt ? g : best),
    null
  );
  const validUntil = lastGrant
    ? new Date(lastGrant.createdAt.getTime() + lastGrant.accessDays * DAY_MS)
    : null;

  // Limite = o que acabou primeiro. Prazo: so conta se JA venceu. Saldo: a data
  // do consumo que zerou (fallback: o proprio grant, p/ pacote de 0 creditos).
  const deadlineHit = validUntil && validUntil.getTime() <= now.getTime() ? validUntil : null;
  const balanceHit =
    totalCredits - input.consumed <= 0
      ? (input.lastConsumptionAt ?? lastGrant?.createdAt ?? null)
      : null;
  const hits = [deadlineHit, balanceHit].filter((d): d is Date => d !== null);
  const limitReachedAt = hits.length ? new Date(Math.min(...hits.map((d) => d.getTime()))) : null;
  const graceUntil = limitReachedAt ? new Date(limitReachedAt.getTime() + GRACE_DAYS * DAY_MS) : null;

  let state: AccountState;
  if (input.suspendedAt || !lastGrant) state = "bloqueada";
  else if (!limitReachedAt) state = "ativa";
  else if (graceUntil && now.getTime() <= graceUntil.getTime()) state = "grace";
  else state = "bloqueada";

  return { state, totalCredits, consumed: input.consumed, balance, validUntil, limitReachedAt, graceUntil };
}
