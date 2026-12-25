// Grava o ledger de exclusao de produto ANTES do delete (o cascade apaga
// AiGeneration/ProductImage junto, entao depois nao da mais pra saber se o
// produto estava finalizado). Um unico ponto para as tres rotas que apagam
// produto: /curation/products/delete, /curation/products/reset e
// DELETE /projects/[id]?permanent=1.
//
// Usa a MESMA definicao de finalizado do relatorio (finalizeProduct), entao um
// produto apagado continua contando igual a um vivo.
import { imageSetOf } from "@/lib/image-sets";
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
        project: { select: { name: true, imageSet: true, requiredPhotoCount: true, baseOnly: true, owner: { select: { clientAccountId: true } } } },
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
        imageSet: imageSetOf(p.project),
        requiredPhotoCount: p.project?.requiredPhotoCount,
        baseOnly: p.project?.baseOnly,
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

// Apaga produtos EM LOTES, uma transacao por lote (ledger + webhookLog + produto).
// Uma transacao unica pro conjunto inteiro estourava o limite de 5s do Prisma
// (P2028: "8741 ms passed since the start of the transaction") — o trabalho
// cresce com a quantidade: o ledger acima le cada produto com 3 relacoes
// aninhadas e o delete dispara cascade em AiGeneration/ProductImage/
// ReviewDecision. Aconteceu de verdade em producao ao apagar 300 produtos.
//
// A unidade atomica e o LOTE, nao a chamada: se um lote falhar, os anteriores
// ficam apagados e quem chama recebe quantos foram. "Tudo ou nada" com 300
// produtos so trocaria esse erro por outro — seguraria uma conexao do pooler por
// dezenas de segundos (o incidente P2024 do connection_limit, ver CLAUDE.md).
const LOTE = 50;

export async function deleteProductsInBatches(
  prisma: PrismaClient,
  productReviewIds: string[],
  projectId: string,
  deletedByEmail: string | null
): Promise<{ deleted: number; error: string | null }> {
  let deleted = 0;
  for (let i = 0; i < productReviewIds.length; i += LOTE) {
    const lote = productReviewIds.slice(i, i + LOTE);
    try {
      deleted += await prisma.$transaction(
        async (tx) => {
          // ANTES de apagar: o cascade leva AiGeneration/ProductImage e depois nao
          // da mais pra saber se o produto estava finalizado.
          await recordDeletedProducts(tx, lote, deletedByEmail);
          // WebhookLog e SetNull no delete do produto - apaga junto pra nao deixar orfao.
          await tx.webhookLog.deleteMany({ where: { productReviewId: { in: lote } } });
          // projectId repetido de proposito: nunca apagar produto de outro projeto.
          const r = await tx.productReview.deleteMany({ where: { id: { in: lote }, projectId } });
          return r.count;
        },
        { timeout: 20_000, maxWait: 10_000 }
      );
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e);
      console.error(`[deleted-product-log] lote ${Math.floor(i / LOTE) + 1} falhou apos ${deleted} produto(s): ${error}`);
      return { deleted, error };
    }
  }
  return { deleted, error: null };
}
