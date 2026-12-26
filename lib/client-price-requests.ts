import { prisma } from "./prisma";
import { markets } from "./portal-pricing";
import { activeProject } from "./portal-access";

export type PriceRequest = { market: string; priceCents: number; comment: string };

export const priceChangeMessage = "O cliente pediu ajuste deste preço. Reveja e aprove uma nova proposta nesta plataforma.";

export const priceRequestSelect = {
  marketplace: true, approvedAt: true,
  clientDecisions: {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: 1,
    select: { decision: true, comment: true, priceCents: true, createdAt: true }
  }
};

export function pendingPrice(approval: {
  marketplace: string; approvedAt: Date;
  clientDecisions: { decision: string; comment: string | null; priceCents: number; createdAt: Date }[];
}): PriceRequest | null {
  const latest = approval.clientDecisions[0];
  // Retirar a aprovação ou alterar o custo muda updatedAt. Só a nova proposta
  // aprovada pela equipe avança approvedAt e encerra o pedido daquela loja.
  if (latest?.decision !== "changes" || latest.createdAt < approval.approvedAt) return null;
  return { market: approval.marketplace, priceCents: latest.priceCents, comment: latest.comment ?? "" };
}

// Somente para telas internas, após conferir o escopo do operador.
export async function openPriceRequests(projectIds: string[], productReviewId?: string) {
  if (!projectIds.length) return [];
  const rows = await prisma.marketplacePriceApproval.findMany({
    where: { projectId: { in: projectIds }, project: activeProject, productReviewId,
      marketplace: { in: Object.keys(markets) }, clientDecisions: { some: { decision: "changes" } } },
    select: { projectId: true, productReviewId: true, ...priceRequestSelect },
    orderBy: { marketplace: "asc" }
  });
  return rows.flatMap(row => {
    const price = pendingPrice(row);
    return price ? [{ projectId: row.projectId, productId: row.productReviewId, ...price }] : [];
  });
}

export async function productRequests(projectId: string) {
  const [notes, prices] = await Promise.all([
    prisma.reviewNote.findMany({
      where: { projectId, origin: "cliente", resolvedAt: null },
      select: { productReviewId: true }, distinct: ["productReviewId"]
    }),
    openPriceRequests([projectId])
  ]);
  const labels = new Map<string, string[]>();
  for (const n of notes) labels.set(n.productReviewId, ["Cadastro"]);
  for (const p of prices) labels.set(p.productId, [...labels.get(p.productId) ?? [], "Preço · " + markets[p.market]]);
  return Object.fromEntries(labels);
}
