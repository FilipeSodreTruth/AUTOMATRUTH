import { prisma } from "@/lib/prisma";
import { classifyProductsWithAi, CategoryOption } from "@/lib/product-category-classifier";
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";

const BATCH_SIZE = 30;

// Normaliza pra comparar nomes de categoria ignorando diferenca de espaco
// duplicado/nas pontas e maiuscula/minuscula - a IA as vezes nao copia o nome
// existente ao pe da letra, e pedir mais capricho no prompt nao e confiavel
// (instrucao de prompt e so instrucao, nao trava - ver clampTitleSeo em
// lib/ai-copy.ts pro mesmo principio ja documentado neste repo). NAO pega
// nomes genuinamente diferentes (ex.: "Cores" vs "Cores e Acabamentos") -
// isso exigiria correspondencia por significado, fora do escopo.
export function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

// Acha, entre as categorias existentes, uma cujo nome normalizado bate com o
// nome dado - undefined se nenhuma bater.
export function findMatchingCategory(
  existingCategories: CategoryOption[],
  name: string
): CategoryOption | undefined {
  const normalized = normalizeCategoryName(name);
  return existingCategories.find((c) => normalizeCategoryName(c.name) === normalized);
}

// Classifica os produtos importados em categoria, por IA, reaproveitando as
// categorias que ja existem no projeto (busca de novo a cada lote, para um lote
// posterior reaproveitar categoria criada por um lote anterior NESTA mesma
// importacao). Falha de rede/rate limit num lote nao derruba o import - os
// produtos daquele lote ficam com categoryId null (tratado como "precisa de
// fotos extra" no gate de exportacao ate alguem corrigir).
//
// Roda SINCRONO no fim de app/api/curation/products/bulk/route.ts, awaited antes
// da resposta do import - por isso todo o corpo fica num try/catch: uma falha
// transitoria aqui (banco, rede) nao pode derrubar a resposta HTTP do import, que
// ja tem as linhas commitadas pelo loop de importRow antes desta funcao rodar.
export async function classifyProductCategories(projectId: string, productIds: string[]): Promise<void> {
  if (!CATEGORY_REFERENCE_PHOTOS_ENABLED) return;
  if (!productIds.length) return;
  try {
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
          const matched = findMatchingCategory(existingCategories, result.categoryName);
          const category = matched
            ? await prisma.productCategory.findUniqueOrThrow({ where: { id: matched.id } })
            : await prisma.productCategory.upsert({
                where: { projectId_name: { projectId, name: result.categoryName } },
                update: {},
                create: { projectId, name: result.categoryName }
              });
          await prisma.productReview.update({ where: { id: result.productId }, data: { categoryId: category.id, manualReferenceMode: false } });
          await syncCategoryReferenceSlots(result.productId, category);
        }
      } catch {
        // best-effort: produtos deste lote continuam sem categoria.
      }
    }
  } catch (error) {
    // Falha ao ler projeto/produtos (ex.: soluco transitorio do pooler): o import
    // ja respondeu ok pro operador, so a classificacao fica pendente - nunca deixa
    // essa leitura derrubar a resposta HTTP do bulk import.
    console.error("classifyProductCategories: falha ao classificar produtos importados", error);
  }
}
