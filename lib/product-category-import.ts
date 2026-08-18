import { prisma } from "@/lib/prisma";
import { classifyProductsWithAi } from "@/lib/product-category-classifier";

const BATCH_SIZE = 30;

// Classifica os produtos importados em categoria, por IA, reaproveitando as
// categorias que ja existem no projeto (busca de novo a cada lote, para um lote
// posterior reaproveitar categoria criada por um lote anterior NESTA mesma
// importacao). Falha de rede/rate limit num lote nao derruba o import - os
// produtos daquele lote ficam com categoryId null (tratado como "precisa de
// fotos extra" no gate de exportacao ate alguem corrigir).
export async function classifyProductCategories(projectId: string, productIds: string[]): Promise<void> {
  if (!productIds.length) return;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { baseOnly: true } });
  if (!project || project.baseOnly) return;

  const products = await prisma.productReview.findMany({
    where: { id: { in: productIds } },
    select: { id: true, originalName: true, brand: true, productType: true }
  });
  if (!products.length) return;

  for (let i = 0; i < products.length; i += BATCH_SIZE) {
    const batch = products.slice(i, i + BATCH_SIZE);
    const existingCategories = await prisma.productCategory.findMany({
      where: { projectId },
      select: { id: true, name: true }
    });
    try {
      const results = await classifyProductsWithAi(
        batch.map((p) => ({ id: p.id, name: p.originalName, brand: p.brand, productType: p.productType })),
        existingCategories
      );
      for (const result of results) {
        const category = await prisma.productCategory.upsert({
          where: { projectId_name: { projectId, name: result.categoryName } },
          update: {},
          create: { projectId, name: result.categoryName }
        });
        await prisma.productReview.update({ where: { id: result.productId }, data: { categoryId: category.id } });
      }
    } catch {
      // best-effort: produtos deste lote continuam sem categoria.
    }
  }
}
