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
