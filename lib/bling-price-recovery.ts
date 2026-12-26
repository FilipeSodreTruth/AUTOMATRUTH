import { z } from "zod";
import { prisma } from "./prisma";
import { inspect, LinkError, type Change } from "./bling-multi";
import { isBlingPricePushLeaseActive } from "./bling-price-lease";

export const reviewAction = z.strictObject({
  action: z.literal("review"), planId: z.string().min(1).max(128)
});
export const resolveAction = z.strictObject({
  action: z.literal("resolve"), planId: z.string().min(1).max(128),
  checked: z.literal(true), prices: z.array(z.number().int().nonnegative()).min(1)
});

const storedPlan = z.object({
  dest: z.object({
    project: z.string(), market: z.enum(["mercado_livre", "shopee", "tiktok"]),
    store: z.number().int().positive(),
    members: z.array(z.object({ sku: z.string(), id: z.string().nullable() })).min(1)
  }),
  changes: z.array(z.object({
    product: z.number().int().positive(), sku: z.string(), id: z.string(), code: z.string(),
    state: z.string(), before: z.number().int().nonnegative(), after: z.number().int().positive(),
    variants: z.array(z.number().int().positive())
  })).min(1)
});

function sameBinding(previous: Change, current: Change) {
  return previous.product === current.product && previous.id === current.id && previous.code === current.code &&
    previous.sku === current.sku && previous.state === current.state && previous.after === current.after &&
    JSON.stringify(previous.variants) === JSON.stringify(current.variants);
}

// Lê exclusivamente o destino original. Nunca reconstrói o envio com os preços de hoje.
export async function reviewInterruptedPlan(
  projectId: string, actorId: string, input: z.infer<typeof reviewAction> | z.infer<typeof resolveAction>, admin: boolean
) {
  const plan = await prisma.blingPricePlan.findFirst({
    where: { id: input.planId, projectId, ...(!admin && { actorId }), status: { in: ["processing", "uncertain"] } }
  });
  if (!plan) throw new LinkError("Conferência indisponível. Consulte o operador do envio ou um administrador.");
  if (plan.status === "processing" && isBlingPricePushLeaseActive(plan.updatedAt, new Date())) {
    throw new LinkError("Envio em andamento. Aguarde cinco minutos sem atividade antes de conferir.");
  }

  const original = JSON.parse(plan.snapshot);
  const { dest, changes } = storedPlan.parse(original);
  if (dest.project !== projectId || dest.market !== plan.marketplace) {
    throw new LinkError("O destino da prévia diverge do envio registrado.");
  }
  const observed = await inspect(dest, changes[0].after);
  if (observed.length !== changes.length || observed.some((c, i) => !sameBinding(changes[i], c))) {
    throw new LinkError("Vínculo, variações ou situação mudaram. Confira no Bling. O reenvio continua bloqueado.");
  }
  const prices = observed.map(c => c.before);
  if (input.action === "review") {
    return { review: { changes, prices, store: dest.store, skus: dest.members.map(m => m.sku) } };
  }
  if (JSON.stringify(input.prices) !== JSON.stringify(prices)) {
    throw new LinkError("Os preços mudaram desde a consulta. Confira novamente.");
  }

  // A confirmação fecha somente a pendência. Descarta prévias antigas, sem iniciar outro PUT.
  const outcome = prices.every((price, i) => price === changes[i].after) ? "confirmed" : "divergent";
  await prisma.$transaction(async tx => {
    const closed = await tx.blingPricePlan.updateMany({
      where: { id: plan.id, projectId, status: plan.status, updatedAt: plan.updatedAt },
      data: { status: "reconciled", snapshot: JSON.stringify({
        ...original, reconciliation: { actorId, at: new Date(), previousStatus: plan.status, outcome, prices }
      }) }
    });
    if (closed.count !== 1) throw new LinkError("Este envio mudou ou já foi conferido. Atualize o lote.");
    await tx.blingPricePlan.updateMany({
      where: { projectId, productId: plan.productId, marketplace: plan.marketplace, status: "preview" },
      data: { status: "invalid" }
    });
  });
  return { resolved: true, outcome };
}
