import { randomUUID } from 'node:crypto';
import type { Prisma, ProductImage } from '@prisma/client';
import { prisma } from '@/lib/prisma';
const STALE_MS = 10 * 60 * 1000;
type Claim = { claimed: true; generationId: string; image: ProductImage & { correctionRequested: boolean } } | { claimed: false; reason: string };

export async function claimSlotDirect(productId: string, slot: string, staleMs = STALE_MS, supportsImageEdits = true, db: Prisma.TransactionClient = prisma): Promise<Claim> {
  const existing = await db.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot } } });
  const nonce = randomUUID();
  if (existing) {
    if (!['queued','rejected','generating'].includes(existing.status)) return { claimed: false, reason: 'ja gerada ou descartada' };
    if (existing.status === 'generating' && Date.now() - existing.updatedAt.getTime() < staleMs) return { claimed: false, reason: 'em andamento' };
    if (!supportsImageEdits && (existing.publicUrl || existing.rejectionReason || existing.correctionHistory)) {
      return { claimed: false, reason: 'Atualize o robô para editar com a foto rejeitada e o histórico.' };
    }
    const correctionRequested = existing.status === 'rejected' || (existing.status === 'generating' &&
      (existing.generationId?.startsWith('edit:') || (!existing.generationId?.startsWith('generate:') && Boolean(existing.publicUrl || existing.rejectionReason))));
    const generationId = `${correctionRequested ? 'edit' : 'generate'}:${nonce}`;
    const updatedAt = new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1));
    const result = await db.productImage.updateMany({
      where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt, generationId: existing.generationId },
      data: { status: 'generating', generationId, updatedAt },
    });
    if (!result.count) return { claimed: false, reason: 'reivindicado por outro' };
    return { claimed: true, generationId, image: { ...existing, status: 'generating', generationId, updatedAt, correctionRequested } };
  }
  try {
    const generationId = `generate:${nonce}`;
    const image = await db.productImage.create({ data: { productReviewId: productId, slot, status: 'generating', generationId } });
    return { claimed: true, generationId, image: { ...image, correctionRequested: false } };
  } catch (error: unknown) {
    if ((error as {code?:string})?.code === 'P2002') return { claimed: false, reason: 'reivindicado por outro' };
    throw error;
  }
}

export async function releaseSlotDirect(productId: string, slot: string, generationId?: string): Promise<boolean> {
  const image = await prisma.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot } } });
  if (!image || image.status !== 'generating') return false;
  if (image.generationId && image.generationId !== generationId) return false;
  const result = await prisma.productImage.updateMany({
    where: { id: image.id, status: 'generating', generationId: image.generationId },
    data: { status: !image.generationId?.startsWith('generate:') && (image.publicUrl || image.rejectionReason) ? 'rejected' : 'queued', generationId: null },
  });
  return result.count > 0;
}
