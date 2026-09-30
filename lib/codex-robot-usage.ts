import { prisma } from "@/lib/prisma";

type RateLimits = {
  plan_type?: unknown;
  primary?: { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown };
  secondary?: { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown };
};

export async function recordCodexRobotUsage(input: {
  operatorId: string | null;
  projectId: string | null;
  productReviewId?: string | null;
  slot?: string | null;
  codexAccountEmail: string | null;
  tokens: { total?: unknown } | null;
  rateLimits: RateLimits | null;
}) {
  const rl = input.rateLimits || {};
  const hasRateLimits = Boolean(rl.primary || rl.secondary);
  const toPercent = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
  const toWindow = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
  const toDate = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;
  const snapshot = {
    planType: rl.plan_type ? String(rl.plan_type) : null,
    primaryPercent: toPercent(rl.primary?.used_percent),
    primaryWindowMin: toWindow(rl.primary?.window_minutes),
    primaryResetsAt: toDate(rl.primary?.resets_at),
    secondaryPercent: toPercent(rl.secondary?.used_percent),
    secondaryWindowMin: toWindow(rl.secondary?.window_minutes),
    secondaryResetsAt: toDate(rl.secondary?.resets_at),
  };
  const usageId = input.codexAccountEmail || input.operatorId || "default";
  const priorUsage = hasRateLimits ? await prisma.codexUsage.findUnique({
    where: { id: usageId },
    select: { primaryPercent: true, primaryResetsAt: true, secondaryPercent: true, secondaryResetsAt: true },
  }) : null;
  if (hasRateLimits) {
    await prisma.codexUsage.upsert({ where: { id: usageId }, create: { id: usageId, ...snapshot }, update: snapshot });
  }

  const operator = input.operatorId
    ? await prisma.user.findUnique({ where: { id: input.operatorId }, select: { email: true } })
    : null;
  const accountKey = input.codexAccountEmail || `unknown:${input.operatorId || "robot"}`;
  const tokensTotal = typeof input.tokens?.total === "number" && Number.isFinite(input.tokens.total)
    ? Math.max(0, Math.round(input.tokens.total))
    : 0;

  await prisma.$transaction(async (tx) => {
    // Serializa leituras de uma mesma conta para que duas requisições paralelas
    // não comparem ambas contra o mesmo snapshot anterior.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${accountKey}))`;
    const operatorScope = input.codexAccountEmail ? {} : { operatorId: input.operatorId };
    const [previousPrimary, previousWeekly] = await Promise.all([
      tx.codexRobotUsageEvent.findFirst({
        where: { codexAccountEmail: input.codexAccountEmail, ...operatorScope, primaryResetsAt: snapshot.primaryResetsAt },
        orderBy: { createdAt: "desc" },
        select: { primaryPercent: true },
      }),
      tx.codexRobotUsageEvent.findFirst({
        where: { codexAccountEmail: input.codexAccountEmail, ...operatorScope, secondaryResetsAt: snapshot.secondaryResetsAt },
        orderBy: { createdAt: "desc" },
        select: { secondaryPercent: true },
      }),
    ]);
    const priorPrimaryPercent = previousPrimary?.primaryPercent ?? (
      priorUsage?.primaryResetsAt && snapshot.primaryResetsAt && priorUsage.primaryResetsAt.getTime() === snapshot.primaryResetsAt.getTime()
        ? priorUsage.primaryPercent
        : null
    );
    const priorWeeklyPercent = previousWeekly?.secondaryPercent ?? (
      priorUsage?.secondaryResetsAt && snapshot.secondaryResetsAt && priorUsage.secondaryResetsAt.getTime() === snapshot.secondaryResetsAt.getTime()
        ? priorUsage.secondaryPercent
        : null
    );
    const delta = (current: number | null, before: number | null | undefined) =>
      current !== null && before != null && current >= before ? current - before : null;
    await tx.codexRobotUsageEvent.create({
      data: {
        operatorId: input.operatorId,
        operatorEmail: operator?.email?.toLowerCase() || null,
        codexAccountEmail: input.codexAccountEmail,
        projectId: input.projectId,
        productReviewId: input.productReviewId || null,
        slot: input.slot || null,
        tokensTotal,
        primaryPercent: snapshot.primaryPercent,
        primaryDeltaPercent: delta(snapshot.primaryPercent, priorPrimaryPercent),
        primaryResetsAt: snapshot.primaryResetsAt,
        secondaryPercent: snapshot.secondaryPercent,
        secondaryDeltaPercent: delta(snapshot.secondaryPercent, priorWeeklyPercent),
        secondaryResetsAt: snapshot.secondaryResetsAt,
      },
    });
  });
}
