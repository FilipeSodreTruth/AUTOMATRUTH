import { randomUUID } from 'node:crypto';
import type { Prisma, ProductImage } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { appendCorrection, buildImageEditContext, correctionHistoryOf, type ImageCorrection } from '@/scripts/image-edit-context.mjs';

import { FURNITURE_SLOTS } from '@/lib/image-roles';
import { FURNITURE_AMBIENT_SLOT, FURNITURE_BASE_SLOT, readyFurnitureBase } from '@/lib/image-sets';

const MAX_ACCUMULATED_REFERENCES = 10; // Reserva seis entradas para as fotos originais (limite total da API: 16).

export class ImageRevisionError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}

export async function archiveImageRevision(tx: Prisma.TransactionClient, image: ProductImage, referenceUrls?: string[], appliedCorrections?: ImageCorrection[]) {
  if (!image.publicUrl) return;
  return tx.productImageRevision.upsert({
    where: { productImageId_publicUrl: { productImageId: image.id, publicUrl: image.publicUrl } },
    create: {
      productImageId: image.id, publicUrl: image.publicUrl, storagePath: image.storagePath,
      refImageUrl: image.refImageUrl, promptUsed: image.promptUsed,
      referenceUrls: referenceUrls ? JSON.stringify(referenceUrls) : (image.refImageUrl ? JSON.stringify([image.refImageUrl]) : null),
      correctionHistory: JSON.stringify(appliedCorrections ?? correctionHistoryOf(image)),
    },
    update: {},
  });
}

// The same product lock covers cover edits, hover claims and final delivery.
export async function lockFurnitureImages(tx: Prisma.TransactionClient, productId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${productId}))`;
}

export async function invalidateFurnitureHover(tx: Prisma.TransactionClient, productId: string) {
  const hover = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot: FURNITURE_AMBIENT_SLOT } } });
  if (!hover || hover.status === 'discarded') return;
  await archiveImageRevision(tx, hover);
  await tx.productImage.updateMany({
    where: { id: hover.id, status: { not: 'discarded' } },
    data: { status: 'rejected', publicUrl: null, generationId: null, approvedAt: null, approvedByEmail: null, error: null,
      rejectionReason: 'A capa mudou. Usar a nova foto de fundo branco como única base.' },
  });
}

export async function requestImageCorrection(input: {
  productId: string; slot: string; reason: string; referenceSlot?: string; furniture?: boolean;
}) {
  return prisma.$transaction(async tx => {
    if (input.furniture) await lockFurnitureImages(tx, input.productId);
    const images = await tx.productImage.findMany({ where: { productReviewId: input.productId } });
    const image = images.find(i => i.slot === input.slot);
    if (!image) throw new ImageRevisionError('Imagem não encontrada.', 404);
    if (image.status === 'generating') throw new ImageRevisionError('Aguarde a geração atual terminar antes de pedir outra correção.');
    const reference = input.referenceSlot ? images.find(i => i.slot === input.referenceSlot && i.publicUrl && i.id !== image.id) : null;
    if (input.referenceSlot && !reference) throw new ImageRevisionError('Escolha outra imagem disponível deste produto como referência.', 400);
    const previous = correctionHistoryOf(image);
    if (image.rejectionReason && !previous.some(entry => entry.text === image.rejectionReason)) {
      previous.push({ id: randomUUID(), text: image.rejectionReason, scope: 'image', createdAt: image.updatedAt.toISOString() });
    }
    const history = appendCorrection(JSON.stringify(previous), {
      id: randomUUID(), text: input.reason || 'Refazer a imagem corrigindo defeitos visuais.', createdAt: new Date().toISOString(),
      scope: 'image',
      ...(reference?.publicUrl ? { referenceSlot: reference.slot, referenceUrl: reference.publicUrl } : {}),
    });
    const correctionHistory = JSON.stringify(history);
    const context = buildImageEditContext({ image: { ...image, rejectionReason: null, correctionHistory } });
    if (context && context.referenceUrls.length > MAX_ACCUMULATED_REFERENCES) throw new ImageRevisionError('O histórico desta foto excedeu o limite de referências da geração.', 400);
    if (context && context.prompt.length > 30000) throw new ImageRevisionError('O histórico desta foto excedeu o limite de texto da geração.', 400);
    await archiveImageRevision(tx, image);
    const result = await tx.productImage.updateMany({
      where: { id: image.id, updatedAt: image.updatedAt, status: image.status },
      data: { status: 'rejected', rejectionReason: input.reason || null, correctionHistory, generationId: null, approvedAt: null, approvedByEmail: null, error: null },
    });
    if (!result.count) throw new ImageRevisionError('A imagem mudou enquanto você corrigia. Atualize e tente novamente.');
    if (input.furniture && input.slot === FURNITURE_BASE_SLOT) await invalidateFurnitureHover(tx, input.productId);
    return { id: image.id, slot: image.slot, status: 'rejected' };
  });
}

export type ImageDelivery = {
  publicUrl: string; storagePath?: string; refImageUrl?: string | null; promptUsed?: string | null;
  label?: string | null; tokensTotal?: number | null; tokensInput?: number | null; tokensOutput?: number | null;
  codexAccountEmail?: string | null; fidelityWarning?: string | null;
};

export async function saveGeneratedImage(input: {
  productId: string; slot: string; generationId?: string | null; data: ImageDelivery; referenceUrls: string[]; appliedCorrections?: ImageCorrection[]; furniture?: boolean;
}) {
  return prisma.$transaction(async tx => {
    if (input.furniture) await lockFurnitureImages(tx, input.productId);
    const image = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: input.productId, slot: input.slot } } });
    if (!image || image.status !== 'generating') throw new ImageRevisionError('Esta geração não está mais ativa.');
    if (!input.generationId || image.generationId !== input.generationId) {
      throw new ImageRevisionError('A entrega pertence a uma geração antiga. Atualize o robô e tente novamente.');
    }
    if (input.furniture && input.slot === FURNITURE_AMBIENT_SLOT) {
      const base = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: input.productId, slot: FURNITURE_BASE_SLOT } } });
      const baseUrl = readyFurnitureBase(base ? [base] : [])?.publicUrl;
      if (!baseUrl || input.data.refImageUrl !== baseUrl || image.refImageUrl !== baseUrl) {
        throw new ImageRevisionError('A capa mudou durante o envio; refaça a ambientada.');
      }
    }
    await archiveImageRevision(tx, image);
    const data = { ...input.data, status: 'pending_review', generationId: null, rejectionReason: null, error: null, approvedAt: null, approvedByEmail: null, fidelityWarning: input.data.fidelityWarning ?? null };
    const result = await tx.productImage.updateMany({ where: { id: image.id, generationId: image.generationId, status: 'generating' }, data });
    if (!result.count) throw new ImageRevisionError('A geração foi substituída enquanto a imagem era enviada.');
    const delivered = { ...image, ...data } as ProductImage;
    await archiveImageRevision(tx, delivered, input.referenceUrls, input.appliedCorrections);
    if (input.furniture && input.slot === FURNITURE_BASE_SLOT) await invalidateFurnitureHover(tx, input.productId);
    return delivered;
  });
}

export async function restoreImageRevision(input: { productId: string; slot: string; revisionId: string }) {
  return prisma.$transaction(async tx => {
    const furniture = FURNITURE_SLOTS.includes(input.slot);
    if (furniture) await lockFurnitureImages(tx, input.productId);
    const image = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: input.productId, slot: input.slot } } });
    if (!image) throw new ImageRevisionError('Imagem não encontrada.', 404);
    if (image.status === 'generating') throw new ImageRevisionError('Aguarde a geração atual antes de restaurar uma versão.');
    const revision = await tx.productImageRevision.findFirst({ where: { id: input.revisionId, productImageId: image.id } });
    if (!revision) throw new ImageRevisionError('Versão não encontrada nesta imagem.', 404);
    if (furniture && input.slot === FURNITURE_AMBIENT_SLOT) {
      const base = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: input.productId, slot: FURNITURE_BASE_SLOT } } });
      const baseUrl = readyFurnitureBase(base ? [base] : [])?.publicUrl;
      if (!baseUrl || revision.refImageUrl !== baseUrl) throw new ImageRevisionError('Esta versão usa outra capa. Refaça a ambientada com a capa atual.');
    }
    await archiveImageRevision(tx, image);
    const result = await tx.productImage.updateMany({ where: { id: image.id, updatedAt: image.updatedAt, status: image.status }, data: {
      publicUrl: revision.publicUrl, storagePath: revision.storagePath, refImageUrl: revision.refImageUrl,
      promptUsed: revision.promptUsed, correctionHistory: JSON.stringify(correctionHistoryOf(revision).filter(entry => !entry.sourceSlot || entry.sourceSlot === input.slot)),
      status: 'pending_review', generationId: null, rejectionReason: null, error: null, fidelityWarning: null, approvedAt: null, approvedByEmail: null,
    } });
    if (!result.count) throw new ImageRevisionError('A imagem mudou. Atualize antes de restaurar.');
    if (furniture && input.slot === FURNITURE_BASE_SLOT) await invalidateFurnitureHover(tx, input.productId);
    return { id: image.id, slot: image.slot, status: 'pending_review' };
  });
}
