// Debita 1 cadastro quando o produto de uma conta CLIENTE fica FINALIZADO -
// mesma definicao canonica do relatorio (lib/product-report.finalizeProduct):
// copy ai_approved + fotos aprovadas conforme o projeto (ou fotos proprias). Idempotente:
// CreditConsumption.productReviewId e @unique - reaprovar nao debita 2x.
// Consumo e DEFINITIVO: desaprovar depois nao devolve credito (fecharia a
// brecha aprova -> exporta -> desaprova).
import { imageSetOf } from "@/lib/image-sets";
import { prisma } from "@/lib/prisma";
import { finalizeProduct, hasCopyContent, ReportProduct } from "@/lib/product-report";

export async function maybeConsumeCredit(
  productReviewId: string,
  approvedByEmail?: string | null
): Promise<{ consumed: boolean }> {
  const product = await prisma.productReview.findUnique({
    where: { id: productReviewId },
    select: {
      id: true,
      originalName: true,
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
  const accountId = product?.project?.owner?.clientAccountId;
  if (!product || !accountId) return { consumed: false };

  const report: ReportProduct = {
    id: product.id,
    projectId: product.projectId,
    projectName: product.project?.name ?? null,
    imageSet: imageSetOf(product.project),
    requiredPhotoCount: product.project?.requiredPhotoCount,
    baseOnly: product.project?.baseOnly,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    ownImages: product.ownImages,
    // 1 produto so: aqui o custo de trazer o texto e irrelevante (no relatorio nao e).
    aiGenerations: product.aiGenerations.map((g) => ({
      ...g,
      hasContent: hasCopyContent(g.titleSeo, g.descriptionHtml),
    })),
    images: product.images,
  };
  if (!finalizeProduct(report)) return { consumed: false };

  try {
    await prisma.creditConsumption.create({
      data: {
        clientAccountId: accountId,
        productReviewId: product.id,
        productName: product.originalName,
        projectId: product.projectId,
        projectName: product.project?.name ?? null,
        userEmail: approvedByEmail ?? null,
      },
    });
    return { consumed: true };
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === "P2002") return { consumed: false }; // ja consumido
    // Aprovacao nao pode falhar por causa do ledger: loga e segue.
    console.error(`[client-consume] falha ao consumir ${productReviewId}: ${e instanceof Error ? e.message : e}`);
    return { consumed: false };
  }
}
