import { prisma } from "@/lib/prisma";
import type { StageCounts } from "@/lib/workflow-stage";

export type ProhibitedRow = {
  id: string; originalName: string; sku: string | null;
  prohibitedMarketplaces: string | null; prohibitedReason: string | null;
};

const QUALIFY_DECISIONS = ["confirmed", "partial_reference", "visual_reference", "manual_source"];

const productInclude = {
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1, include: { candidate: true } },
  candidates: { orderBy: [{ score: "desc" as const }, { createdAt: "desc" as const }], take: 1 },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  images: { select: { status: true } }
};

export type QueueProduct = Awaited<ReturnType<typeof getProductQueue>>[number];

export async function getProductQueue(projectId: string) {
  // Pais + produtos simples (asc = mesma ordem da navegacao prev/next).
  const baseProducts = await prisma.productReview.findMany({
    where: { projectId, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" },
    include: productInclude
  });

  // Variacoes ENTRAM na fila quando o pai NAO clona ("Clonar dados do pai" = Nao):
  // cada variacao gera a propria descricao. Pai que clona (Sim) -> so o pai aparece.
  const nonCloningParentSkus = baseProducts
    .filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku)
    .map((p) => p.sku as string);
  const shownVariations = nonCloningParentSkus.length
    ? await prisma.productReview.findMany({
        where: { projectId, relationType: "variation", parentSku: { in: nonCloningParentSkus } },
        orderBy: { createdAt: "asc" },
        include: productInclude
      })
    : [];
  const variationsByParentSku = new Map<string, typeof shownVariations>();
  for (const v of shownVariations) {
    if (!v.parentSku) continue;
    variationsByParentSku.set(v.parentSku, [...(variationsByParentSku.get(v.parentSku) ?? []), v]);
  }
  // Cada pai seguido das suas variacoes (quando o pai nao clona).
  const products = baseProducts.flatMap((p) =>
    p.relationType === "parent" && p.sku && variationsByParentSku.has(p.sku)
      ? [p, ...(variationsByParentSku.get(p.sku) ?? [])]
      : [p]
  );
  return products;
}

export async function getQueueCounts(projectId: string): Promise<{
  counts: StageCounts;
  firstPendingId: string | null;
  prohibited: ProhibitedRow[];
  lowConfidence: number;
}> {
  const products = await getProductQueue(projectId);
  const baseProducts = products.filter((p) => p.relationType !== "variation");
  const shownVariations = products.filter((p) => p.relationType === "variation");

  // Produtos com FOTO gerada aguardando revisao (mesma categoria "review" do filtro
  // de imagens do grid): tem imagem pending_review/aprovada parcial, e nao "minhas fotos".
  const photosToReview = products.filter((p) => {
    if (p.useOwnImages) return false;
    const visible = (p.images ?? []).filter((i) => i.status !== "rejected");
    const approved = visible.filter((i) => i.status === "approved").length;
    const pending = visible.filter((i) => i.status === "pending_review").length;
    if (approved >= 4) return false;
    return pending > 0 || approved > 0;
  }).length;

  // Produtos da fila (nao proibidos, nao "minhas fotos") com alguma imagem ainda sendo gerada.
  const photosGenerating = products.filter((p) => {
    if (p.status === "prohibited") return false;
    if (p.useOwnImages) return false;
    return (p.images ?? []).some((i) => i.status === "generating");
  }).length;

  const [counts, firstPending, readyForAi, prohibited, exported, exportedReady, lowConfidence] = await Promise.all([
    prisma.productReview.groupBy({ by: ["status"], _count: { _all: true }, where: { projectId } }),
    prisma.productReview.findFirst({ where: { projectId, status: "pending_review" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.productReview.count({
      where: {
        projectId,
        decisions: { some: { decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] } } },
        NOT: { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
      }
    }),
    prisma.productReview.findMany({
      where: { projectId, status: "prohibited" },
      orderBy: { createdAt: "desc" },
      select: { id: true, originalName: true, sku: true, prohibitedMarketplaces: true, prohibitedReason: true }
    }),
    // Exportados: status "exported" OU ja enviados a algum ERP (Bling/Olist), sem dupla contagem.
    prisma.productReview.count({
      where: { projectId, OR: [{ status: "exported" }, { blingExportedAt: { not: null } }, { olistExportedAt: { not: null } }] }
    }),
    // Prontos que ja foram enviados a algum ERP (Bling/Olist): descontados de readyToExport.
    prisma.productReview.count({
      where: {
        projectId,
        status: { in: ["ai_approved", "ready_to_export"] },
        OR: [{ blingExportedAt: { not: null } }, { olistExportedAt: { not: null } }]
      }
    }),
    prisma.productReview.count({
      where: {
        projectId,
        relationType: { not: "variation" },
        status: { not: "prohibited" },
        OR: [{ confidenceLevel: "baixa" }, { scoreChosen: { lt: 65 } }]
      }
    })
  ]);
  const count = Object.fromEntries(counts.map((item) => [item.status, item._count._all]));

  // Variacoes prontas para gerar (pai confirmado, nao clona, variacao sem texto):
  // entram no contador de "Gerar descricoes" para o botao nao ficar desabilitado.
  const qualifyingParentSkus = new Set(
    baseProducts
      .filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku && QUALIFY_DECISIONS.includes(p.decisions[0]?.decision ?? ""))
      .map((p) => p.sku as string)
  );
  const variationsReadyForAi = shownVariations.filter(
    (v) => v.parentSku && qualifyingParentSkus.has(v.parentSku) && !["ai_generated", "ai_approved"].includes(v.aiGenerations[0]?.status ?? "")
  ).length;
  const totalReadyForAi = readyForAi + variationsReadyForAi;

  const total = products.filter((p) => p.status !== "prohibited").length;
  const readyToExportRaw = (count.ai_approved ?? 0) + (count.ready_to_export ?? 0);

  const stageCounts: StageCounts = {
    total,
    pendingReview: (count.pending_review ?? 0) + (count.reviewing ?? 0),
    readyForAi: totalReadyForAi,
    generatedTexts: count.ai_generated ?? 0,
    photosToReview,
    photosGenerating,
    readyToExport: Math.max(0, readyToExportRaw - exportedReady),
    exported
  };

  return { counts: stageCounts, firstPendingId: firstPending?.id ?? null, prohibited, lowConfidence };
}
