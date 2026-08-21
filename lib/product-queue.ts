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
  // slot/publicUrl: pra mostrar a foto de fundo branco + mini preview das 4 na
  // lista de produtos (ProductsWorklist), sem bater no banco por produto.
  images: { select: { slot: true, status: true, publicUrl: true } },
  category: { select: { id: true, name: true } }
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
  // O dashboard so precisa de estados. Antes ele carregava a fila inteira com
  // candidatos, prompts e imagens completas, o que estourava o timeout do
  // Postgres em projetos maiores.
  const queueSelect = {
    id: true,
    sku: true,
    parentSku: true,
    originalName: true,
    relationType: true,
    cloneParentData: true,
    status: true,
    useOwnImages: true,
    confidenceLevel: true,
    scoreChosen: true,
    prohibitedMarketplaces: true,
    prohibitedReason: true,
    blingExportedAt: true,
    olistExportedAt: true,
    createdAt: true
  } as const;
  const parentsAndSingles = await prisma.productReview.findMany({
    where: { projectId, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" },
    select: queueSelect
  });
  const nonCloningParentSkus = parentsAndSingles
    .filter((product) => product.relationType === "parent" && !product.cloneParentData && product.sku)
    .map((product) => product.sku as string);
  const variations = nonCloningParentSkus.length
    ? await prisma.productReview.findMany({
        where: { projectId, relationType: "variation", parentSku: { in: nonCloningParentSkus } },
        orderBy: { createdAt: "asc" },
        select: queueSelect
      })
    : [];
  const variationsByParentSku = new Map<string, typeof variations>();
  for (const variation of variations) {
    if (!variation.parentSku) continue;
    variationsByParentSku.set(variation.parentSku, [...(variationsByParentSku.get(variation.parentSku) ?? []), variation]);
  }
  const products = parentsAndSingles.flatMap((product) =>
    product.relationType === "parent" && product.sku && variationsByParentSku.has(product.sku)
      ? [product, ...(variationsByParentSku.get(product.sku) ?? [])]
      : [product]
  );
  const productIds = products.map((product) => product.id);
  const decisions = productIds.length
    ? await prisma.reviewDecision.findMany({
        where: { productReviewId: { in: productIds } },
        orderBy: { createdAt: "desc" },
        select: { productReviewId: true, decision: true }
      })
    : [];
  const generations = productIds.length
    ? await prisma.aiGeneration.findMany({
        where: { productReviewId: { in: productIds } },
        orderBy: { createdAt: "desc" },
        select: { productReviewId: true, status: true }
      })
    : [];
  const images = productIds.length
    ? await prisma.productImage.findMany({
        where: { productReviewId: { in: productIds } },
        select: { productReviewId: true, status: true }
      })
    : [];
  const latestDecisionByProduct = new Map<string, string>();
  for (const decision of decisions) {
    if (!latestDecisionByProduct.has(decision.productReviewId)) latestDecisionByProduct.set(decision.productReviewId, decision.decision);
  }
  const latestGenerationByProduct = new Map<string, string>();
  for (const generation of generations) {
    if (!latestGenerationByProduct.has(generation.productReviewId)) latestGenerationByProduct.set(generation.productReviewId, generation.status);
  }
  const imagesByProduct = new Map<string, string[]>();
  for (const image of images) {
    imagesByProduct.set(image.productReviewId, [...(imagesByProduct.get(image.productReviewId) ?? []), image.status]);
  }

  const baseProducts = products.filter((p) => p.relationType !== "variation");
  const shownVariations = products.filter((p) => p.relationType === "variation");

  // Produtos com FOTO gerada aguardando revisao (mesma categoria "review" do filtro
  // de imagens do grid): tem imagem pending_review/aprovada parcial, e nao "minhas fotos".
  const photosToReview = products.filter((p) => {
    if (p.useOwnImages) return false;
    const visible = (imagesByProduct.get(p.id) ?? []).filter((status) => status !== "rejected");
    const approved = visible.filter((status) => status === "approved").length;
    const pending = visible.filter((status) => status === "pending_review").length;
    if (approved >= 4) return false;
    return pending > 0 || approved > 0;
  }).length;

  // Produtos da fila (nao proibidos, nao "minhas fotos") com alguma imagem ainda sendo gerada.
  const photosGenerating = products.filter((p) => {
    if (p.status === "prohibited") return false;
    if (p.useOwnImages) return false;
    return (imagesByProduct.get(p.id) ?? []).some((status) => status === "generating");
  }).length;

  const count = products.reduce<Record<string, number>>((total, product) => {
    total[product.status] = (total[product.status] ?? 0) + 1;
    return total;
  }, {});
  const firstPendingId = products.find((product) => product.status === "pending_review")?.id ?? null;
  const prohibited = products
    .filter((product) => product.status === "prohibited")
    .map((product) => ({ id: product.id, originalName: product.originalName, sku: product.sku, prohibitedMarketplaces: product.prohibitedMarketplaces, prohibitedReason: product.prohibitedReason }));
  const exported = products.filter((product) => product.status === "exported" || product.blingExportedAt || product.olistExportedAt).length;
  const exportedReady = products.filter((product) => ["ai_approved", "ready_to_export"].includes(product.status) && (product.blingExportedAt || product.olistExportedAt)).length;
  const lowConfidence = baseProducts.filter((product) => product.status !== "prohibited" && (product.confidenceLevel === "baixa" || (product.scoreChosen ?? Infinity) < 65)).length;

  // Variacoes prontas para gerar (pai confirmado, nao clona, variacao sem texto):
  // entram no contador de "Gerar descricoes" para o botao nao ficar desabilitado.
  const qualifyingParentSkus = new Set(
    baseProducts
      .filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku && QUALIFY_DECISIONS.includes(latestDecisionByProduct.get(p.id) ?? ""))
      .map((p) => p.sku as string)
  );
  const variationsReadyForAi = shownVariations.filter(
    (v) => v.parentSku && qualifyingParentSkus.has(v.parentSku) && !["ai_generated", "ai_approved"].includes(latestGenerationByProduct.get(v.id) ?? "")
  ).length;
  const readyForAi = baseProducts.filter(
    (product) => QUALIFY_DECISIONS.includes(latestDecisionByProduct.get(product.id) ?? "") && !["ai_generated", "ai_approved"].includes(latestGenerationByProduct.get(product.id) ?? "")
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

  return { counts: stageCounts, firstPendingId, prohibited, lowConfidence };
}
