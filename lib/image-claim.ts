import { prisma } from "@/lib/prisma";

const STALE_MS = 10 * 60 * 1000;

// Claim server-side (mesma semantica da rota /api/images/claim, sem HTTP).
export async function claimSlotDirect(
  productId: string,
  slot: string,
  staleMs = STALE_MS
): Promise<{ claimed: boolean; reason?: string }> {
  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: productId, slot } },
  });

  if (existing) {
    const fresh = Date.now() - existing.updatedAt.getTime() < staleMs;
    if (existing.status === "approved" || existing.status === "pending_review") {
      return { claimed: false, reason: "ja gerada" };
    }
    if (existing.status === "generating" && fresh) {
      return { claimed: false, reason: "em andamento" };
    }
    // rejeitada OU generating abandonado -> re-reivindica
    await prisma.productImage.update({
      where: { id: existing.id },
      data: { status: "generating" },
    });
    return { claimed: true };
  }

  // Sem linha ainda: cria. Se outro worker criar ao mesmo tempo, a constraint
  // unica dispara P2002 e este perde a corrida.
  try {
    await prisma.productImage.create({
      data: { productReviewId: productId, slot, status: "generating" },
    });
    return { claimed: true };
  } catch (error: any) {
    if (error?.code === "P2002") return { claimed: false, reason: "reivindicado por outro" };
    throw error;
  }
}

export async function releaseSlotDirect(productId: string, slot: string): Promise<void> {
  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: productId, slot } },
  });
  if (existing && existing.status === "generating") {
    await prisma.productImage.delete({ where: { id: existing.id } });
  }
}
