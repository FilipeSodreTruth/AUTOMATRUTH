import { prisma } from "@/lib/prisma";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

type CategoryPhotoInfo = { needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null };

// Sincroniza os slots 5/6 (ProductImage) de UM produto com a categoria atual dele.
// Categoria com needsExtraPhotos e as 2 fotos configuradas: upsert dos 2 slots como
// "generating" (o worker de imagem processa a partir dai). Sem categoria, categoria
// sem needsExtraPhotos, ou faltando alguma das 2 fotos: remove os slots 5/6
// existentes (nunca deixa foto de referencia desatualizada/orfa parada la).
// Reusado por: PATCH /api/products/[id]/category, classifyProductCategories
// (import), PATCH/DELETE /api/projects/[id]/categories/[categoryId] e o upload de
// foto da categoria - unico lugar que decide esse upsert/delete.
export async function syncCategoryReferenceSlots(productId: string, category: CategoryPhotoInfo | null): Promise<void> {
  if (category && category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
    const refs: [string, string] = [category.referencePhoto1Url, category.referencePhoto2Url];
    for (let i = 0; i < REFERENCE_SLOTS.length; i++) {
      const slot = REFERENCE_SLOTS[i];
      await prisma.productImage.upsert({
        where: { productReviewId_slot: { productReviewId: productId, slot } },
        create: { productReviewId: productId, slot, label: i === 0 ? "Referência 1" : "Referência 2", status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null },
        update: { status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null }
      });
    }
    return;
  }
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot: { in: [...REFERENCE_SLOTS] } } });
}
