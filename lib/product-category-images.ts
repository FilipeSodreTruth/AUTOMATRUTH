import { prisma } from "@/lib/prisma";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

type ReferenceSlot = (typeof REFERENCE_SLOTS)[number];
type CategoryPhotoInfo = { needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null };

// Upsert de UM slot de referencia (5 ou 6) com a URL de estilo informada - volta
// pra "generating" (o worker de imagem processa a partir dai) e limpa
// rejeicao/erro anteriores. Primitiva compartilhada: o fluxo de categoria
// (syncCategoryReferenceSlots, so quando as 2 fotos estao definidas) e o modo
// "foto manual" (cada slot independente) usam a MESMA funcao.
export async function upsertReferenceSlot(productId: string, slot: ReferenceSlot, url: string): Promise<void> {
  const label = slot === REFERENCE_SLOTS[0] ? "Referência 1" : "Referência 2";
  await prisma.productImage.upsert({
    where: { productReviewId_slot: { productReviewId: productId, slot } },
    create: { productReviewId: productId, slot, label, status: "generating", styleReferenceUrl: url, rejectionReason: null, error: null },
    update: { status: "generating", styleReferenceUrl: url, rejectionReason: null, error: null }
  });
}

// Remove UM slot de referencia (5 ou 6) - nunca deixa foto orfa/desatualizada
// parada la.
export async function clearReferenceSlot(productId: string, slot: ReferenceSlot): Promise<void> {
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot } });
}

// Sincroniza os slots 5/6 (ProductImage) de UM produto com a categoria atual dele.
// Categoria com needsExtraPhotos e as 2 fotos configuradas: upsert dos 2 slots como
// "generating". Sem categoria, categoria sem needsExtraPhotos, ou faltando alguma
// das 2 fotos: remove os slots 5/6 existentes (nunca deixa foto de referencia
// desatualizada/orfa parada la).
// Reusado por: PATCH /api/products/[id]/category, classifyProductCategories
// (import), PATCH/DELETE /api/projects/[id]/categories/[categoryId] e o upload de
// foto da categoria - unico lugar que decide esse upsert/delete.
export async function syncCategoryReferenceSlots(productId: string, category: CategoryPhotoInfo | null): Promise<void> {
  if (category && category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[0], category.referencePhoto1Url);
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[1], category.referencePhoto2Url);
    return;
  }
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot: { in: [...REFERENCE_SLOTS] } } });
}
