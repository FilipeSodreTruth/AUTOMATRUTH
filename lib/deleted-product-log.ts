// Grava o ledger de exclusao de produto ANTES do delete (o cascade apaga
// AiGeneration/ProductImage junto, entao depois nao da mais pra saber se o
// produto estava finalizado). Um unico ponto para as tres rotas que apagam
// produto: /curation/products/delete, /curation/products/reset e
// DELETE /projects/[id]?permanent=1.
//
// Usa a MESMA definicao de finalizado do relatorio (finalizeProduct), entao um
// produto apagado continua contando igual a um vivo.
import type { Prisma, PrismaClient } from "@prisma/client";
import { finalizeProduct, hasCopyContent, type ReportProduct } from "@/lib/product-report";

type Tx = PrismaClient | Prisma.TransactionClient;

// Nunca lanca: a exclusao nao pode falhar por causa do ledger (mesma regra do
// recordPaidImage). Se o log falhar, o produto ainda e apagado e o erro vai pro
// console — perder a linha do ledger e ruim, travar a operacao do usuario e pior.
export async function recordDeletedProducts(
  tx: Tx,
  productReviewIds: string[],
  deletedByEmail: string | null
): Promise<number> {
  if (!productReviewIds.length) return 0;
  try {
    const produtos = await tx.productReview.findMany({
      where: { id: { in: productReviewIds } },
      select: {
        id: true,
        originalName: true,
        sku: true,
        projectId: true,
        createdAt: true,
        updatedAt: true,
        ownImages: true,
        project: { select: { name: true } },
        aiGenerations: {
          orderBy: { createdAt: "desc" },
          select: { status: true, titleSeo: true, descriptionHtml: true, approvedByEmail: true, approvedAt: true, createdAt: true, updatedAt: true },
        },
        images: { select: { slot: true, status: true, updatedAt: true } },
      },
    });

    const linhas = produtos.map((p) => {
      const report: ReportProduct = {
        id: p.id,
        projectId: p.projectId,
        projectName: p.project?.name ?? null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        ownImages: p.ownImages,
        aiGenerations: p.aiGenerations.map((g) => ({ ...g, hasContent: hasCopyContent(g.titleSeo, g.descriptionHtml) })),
        images: p.images,
      };
      const f = finalizeProduct(report);
      return {
        source: "delete",
        productReviewId: p.id,
        productName: p.originalName,
        sku: p.sku,
        projectId: p.projectId,
        projectName: p.project?.name ?? null,
        wasFinalized: Boolean(f),
        finalizedAt: f?.finalizedAt ?? null,
        workStartedAt: f?.workStartedAt ?? null,
        importedAt: p.createdAt,
        creditedEmail: f?.creditedEmail ?? null,
        deletedByEmail,
      };
    });

    // skipDuplicates: productReviewId e @unique e um id de produto so pode ser
    // apagado uma vez — mas reimportacao pode reciclar o registro, entao nao
    // deixamos o ledger derrubar a exclusao por conflito.
    const r = await tx.deletedProductLog.createMany({ data: linhas, skipDuplicates: true });
    return r.count;
  } catch (e: unknown) {
    console.error(`[deleted-product-log] falha ao registrar ${productReviewIds.length} produto(s): ${e instanceof Error ? e.message : String(e)}`);
    return 0;
  }
}
