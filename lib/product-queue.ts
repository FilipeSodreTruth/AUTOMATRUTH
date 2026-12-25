import { prisma } from "@/lib/prisma";
import type { Prisma, ProductReview } from "@prisma/client";
import { productWorklistQuery } from "@/lib/product-worklist-query";
import type { StageCounts } from "@/lib/workflow-stage";
import { imageSetOf } from "@/lib/image-sets";
import { countsAsRequiredPhoto, countsTowardsPhotoStatus } from "@/lib/image-roles";
import { ownImageCount, SLOTS_NECESSARIOS } from "@/lib/product-report";

export type ProhibitedRow = {
  id: string; originalName: string; sku: string | null;
  prohibitedMarketplaces: string | null; prohibitedReason: string | null;
};

const QUALIFY_DECISIONS = ["confirmed", "partial_reference", "visual_reference", "manual_source"];

// A lista precisa somente dos alertas de confiança. Galeria e links são
// consultados por produto quando o operador abre o editor de texto.
const candidateSelect = {
  select: {
    id: true,
    conflicts: true,
    warnings: true
  }
};

// Escalares que a lista realmente usa. Sem isto vinha a linha inteira, incluindo
// rawSpreadsheetData (68,6% dos escalares, 1,2MB no projeto de 998), linkParse e
// imageArtDirection - nenhum deles lido por tela de lista. Mesmo padrao do
// queueSelect de getQueueCounts logo abaixo.
const productScalars = {
  id: true,
  sku: true,
  gtin: true,
  parentSku: true,
  originalName: true,
  relationType: true,
  cloneParentData: true,
  shareParentDescription: true,
  status: true,
  useOwnImages: true,
  ownImages: true,
  manualPhotoUrl: true,
  confidenceLevel: true,
  scoreChosen: true,
  blingExportedAt: true,
  olistExportedAt: true
} as const;

const productInclude = {
  ...productScalars,
  prohibitedMarketplaces: true,
  prohibitedReason: true,
  project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
  decisions: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: { id: true, decision: true, candidateId: true, candidate: candidateSelect }
  },
  candidates: { orderBy: [{ score: "desc" as const }, { createdAt: "desc" as const }], take: 1, ...candidateSelect },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1, select: { id: true, status: true, titleSeo: true, descriptionHtml: true } },
  // slot/publicUrl: pra mostrar a foto de fundo branco + mini preview das 4 na
  // lista de produtos (ProductsWorklist), sem bater no banco por produto.
  images: { select: { slot: true, status: true, publicUrl: true } },
  category: { select: { id: true, name: true } }
};

// Ordem da fila: pai seguido das suas variacoes, e variacao so entra quando o
// pai NAO clona ("Clonar dados do pai" = Nao). Compartilhada por getProductQueue
// e getQueueOrder pra lista e prev/next nunca divergirem.
type QueueOrderRow = { sku: string | null; parentSku: string | null; relationType: string | null; cloneParentData: boolean };

function nonCloningParentSkus(rows: QueueOrderRow[]) {
  return rows.filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku).map((p) => p.sku as string);
}

function interleaveVariations<T extends QueueOrderRow>(base: T[], variations: T[]): T[] {
  const byParentSku = new Map<string, T[]>();
  for (const variation of variations) {
    if (!variation.parentSku) continue;
    byParentSku.set(variation.parentSku, [...(byParentSku.get(variation.parentSku) ?? []), variation]);
  }
  return base.flatMap((p) =>
    p.relationType === "parent" && p.sku && byParentSku.has(p.sku) ? [p, ...(byParentSku.get(p.sku) ?? [])] : [p]
  );
}

// So a ordem da fila (id + status). A pagina de UM produto usa isto pro
// prev/next e pra contagem de pendentes - antes ela carregava a fila INTEIRA
// (11,4MB) e lia so estes dois campos de cada linha.
export async function getQueueOrder(projectId: string): Promise<{ id: string; status: string }[]> {
  const select = { id: true, sku: true, parentSku: true, relationType: true, cloneParentData: true, status: true } as const;
  const base = await prisma.productReview.findMany({
    where: { projectId, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" },
    select
  });
  const parentSkus = nonCloningParentSkus(base);
  const variations = parentSkus.length
    ? await prisma.productReview.findMany({
        where: { projectId, relationType: "variation", parentSku: { in: parentSkus } },
        orderBy: { createdAt: "asc" },
        select
      })
    : [];
  return interleaveVariations(base, variations).map((p) => ({ id: p.id, status: p.status }));
}

export type QueueProduct = Awaited<ReturnType<typeof getProductQueue>>[number];

type QueueLoadObserver = (phase: string, elapsedMs: number) => void;
type LoadedQueueProduct = Prisma.ProductReviewGetPayload<{ select: typeof productInclude }>;

async function loadPackedWorklist(projectId: string, observe?: QueueLoadObserver): Promise<LoadedQueueProduct[]> {
  const orderStart = observe ? performance.now() : 0;
  // Mantem a selecao de candidatos feita pelo Prisma, inclusive em empates de
  // score/data, e a mesma ordem/intercalacao usada na navegacao anterior/proximo.
  const select = { id: true, sku: true, parentSku: true, relationType: true, cloneParentData: true, status: true,
    candidates: productInclude.candidates };
  const base = await prisma.productReview.findMany({ where: { projectId, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" }, select });
  const parentSkus = nonCloningParentSkus(base);
  const variations = parentSkus.length ? await prisma.productReview.findMany({
    where: { projectId, relationType: "variation", parentSku: { in: parentSkus } }, orderBy: { createdAt: "asc" }, select
  }) : [];
  const seeds = interleaveVariations(base, variations);
  observe?.("fila_ordem", performance.now() - orderStart);
  if (!seeds.length) return [];
  const dataStart = observe ? performance.now() : 0;
  const rows = await prisma.$queryRaw<Omit<LoadedQueueProduct, "candidates">[]>(productWorklistQuery(projectId, seeds.map(p => p.id)));
  observe?.("fila_relacoes", performance.now() - dataStart);
  const byId = new Map(rows.map(row => [row.id, row]));
  return seeds.flatMap(seed => {
    const row = byId.get(seed.id);
    return row ? [{ ...row, candidates: seed.candidates }] : [];
  });
}

async function loadQueueProducts(projectId: string, observe?: QueueLoadObserver) {
  const baseStart = observe ? performance.now() : 0;
  // Pais + produtos simples (asc = mesma ordem da navegacao prev/next).
  const baseProducts = await prisma.productReview.findMany({
    where: { projectId, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" },
    select: productInclude
  });
  observe?.("fila_base", performance.now() - baseStart);

  // Variacoes ENTRAM na fila quando o pai NAO clona ("Clonar dados do pai" = Nao):
  // cada variacao gera a propria descricao. Pai que clona (Sim) -> so o pai aparece.
  const parentSkus = nonCloningParentSkus(baseProducts);
  const variationStart = observe ? performance.now() : 0;
  const shownVariations = parentSkus.length
    ? await prisma.productReview.findMany({
        where: { projectId, relationType: "variation", parentSku: { in: parentSkus } },
        orderBy: { createdAt: "asc" },
        select: productInclude
      })
    : [];
  observe?.("variacoes", performance.now() - variationStart);
  return interleaveVariations(baseProducts, shownVariations);
}

function queueForBrowser(rows: Awaited<ReturnType<typeof loadQueueProducts>>) {
  // Texto completo e metadados dos contadores ficam somente no servidor.
  return rows.map(({ aiGenerations, project, prohibitedMarketplaces: _marketplaces, prohibitedReason: _reason, ...product }) => ({
    imageSet: imageSetOf(project),
    ...product,
    hasAi: Boolean(aiGenerations[0]?.titleSeo || aiGenerations[0]?.descriptionHtml)
  }));
}

export async function getProductQueue(projectId: string) {
  return queueForBrowser(await loadQueueProducts(projectId));
}

type CountProduct = Pick<ProductReview, "id" | "sku" | "parentSku" | "originalName" | "relationType" | "cloneParentData" |
  "status" | "useOwnImages" | "ownImages" | "confidenceLevel" | "scoreChosen" | "prohibitedMarketplaces" | "prohibitedReason" |
  "blingExportedAt" | "olistExportedAt"> & { project?: { imageSet: string; owner: { clientAccountId: string | null } } | null };
type CountSnapshot = {
  products: CountProduct[];
  latestDecisionByProduct: Map<string, string>;
  latestGenerationByProduct: Map<string, string>;
  imagesByProduct: Map<string, Array<{ slot: string; status: string }>>;
};
type QueueSummary = {
  counts: StageCounts;
  firstPendingId: string | null;
  prohibited: ProhibitedRow[];
  lowConfidence: number;
};

export async function getProductWorklistData(projectId: string, requiredPhotoCount = SLOTS_NECESSARIOS, baseOnly = false, observe?: QueueLoadObserver) {
  const rows = await loadPackedWorklist(projectId, observe);
  const countStart = observe ? performance.now() : 0;
  const snapshot: CountSnapshot = {
    products: rows,
    latestDecisionByProduct: new Map(rows.flatMap(p => p.decisions[0] ? [[p.id, p.decisions[0].decision] as const] : [])),
    latestGenerationByProduct: new Map(rows.flatMap(p => p.aiGenerations[0] ? [[p.id, p.aiGenerations[0].status] as const] : [])),
    imagesByProduct: new Map(rows.map(p => [p.id, p.images]))
  };
  const result = { products: queueForBrowser(rows), ...countSnapshot(snapshot, requiredPhotoCount, baseOnly) };
  observe?.("calculo_contadores", performance.now() - countStart);
  return result;
}

export async function getQueueCounts(projectId: string, requiredPhotoCount = SLOTS_NECESSARIOS, baseOnly = false): Promise<QueueSummary> {
  return countSnapshot(await loadCountSnapshot(projectId), requiredPhotoCount, baseOnly);
}

async function loadCountSnapshot(projectId: string): Promise<CountSnapshot> {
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
    ownImages: true,
    confidenceLevel: true,
    scoreChosen: true,
    prohibitedMarketplaces: true,
    prohibitedReason: true,
    blingExportedAt: true,
    olistExportedAt: true,
    createdAt: true,
    project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } }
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
        select: { productReviewId: true, slot: true, status: true }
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
  const imagesByProduct = new Map<string, Array<{ slot: string; status: string }>>();
  for (const image of images) {
    imagesByProduct.set(image.productReviewId, [...(imagesByProduct.get(image.productReviewId) ?? []), image]);
  }

  return { products, latestDecisionByProduct, latestGenerationByProduct, imagesByProduct };
}

function countSnapshot(snapshot: CountSnapshot, requiredPhotoCount: number, baseOnly: boolean): QueueSummary {
  const { products, latestDecisionByProduct, latestGenerationByProduct, imagesByProduct } = snapshot;
  const baseProducts = products.filter((p) => p.relationType !== "variation");
  const shownVariations = products.filter((p) => p.relationType === "variation");

  // Produtos com FOTO gerada aguardando revisao (mesma categoria "review" do filtro
  // de imagens do grid): tem imagem pending_review/aprovada parcial, e nao "minhas fotos".
  const photosToReview = products.filter((p) => {
    if (baseOnly || p.useOwnImages) return false;
    const imageSet = imageSetOf(p.project);
    const targetCount = imageSet === "moveis" ? 6 : requiredPhotoCount;
    const relevantes = (imagesByProduct.get(p.id) ?? []).filter((image) => countsTowardsPhotoStatus(image.slot, imageSet) && image.status !== "rejected");
    const visible = relevantes.filter((image) => image.status !== "discarded");
    const approved = visible.filter((image) => image.status === "approved").length;
    const pending = visible.filter((image) => image.status === "pending_review").length;
    const discarded = relevantes.filter((image) => image.status === "discarded").length;
    const required = Math.max(1, targetCount - (imageSet === "moveis" || targetCount === SLOTS_NECESSARIOS ? discarded : 0));
    if (approved >= required) return false;
    return pending > 0 || approved > 0;
  }).length;

  // Produtos da fila (nao proibidos, nao "minhas fotos") com alguma imagem ainda sendo gerada.
  const photosGenerating = products.filter((p) => {
    if (baseOnly || p.status === "prohibited") return false;
    if (p.useOwnImages) return false;
    return (imagesByProduct.get(p.id) ?? []).some((image) => image.status === "generating" && (
      imageSetOf(p.project) === "moveis" ? countsAsRequiredPhoto(image.slot, "moveis") : !image.slot.includes("-moveis-")
    ));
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
  const readyPhotos = (product: (typeof products)[number]) => {
    if (baseOnly) return true;
    const imageSet = imageSetOf(product.project);
    const targetCount = imageSet === "moveis" ? 6 : requiredPhotoCount;
    if (product.useOwnImages) return ownImageCount(product.ownImages) >= targetCount;
    const relevant = (imagesByProduct.get(product.id) ?? []).filter((image) => countsTowardsPhotoStatus(image.slot, imageSet));
    const approved = relevant.filter((image) => image.status === "approved").length;
    const discarded = relevant.filter((image) => image.status === "discarded").length;
    const threshold = Math.max(1, targetCount - (imageSet === "moveis" || targetCount === SLOTS_NECESSARIOS ? discarded : 0));
    return approved >= threshold;
  };
  const candidateReady = products.filter((product) => ["ai_approved", "ready_to_export"].includes(product.status) && readyPhotos(product));
  const exportedReady = candidateReady.filter((product) => product.blingExportedAt || product.olistExportedAt).length;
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
  const readyToExportRaw = candidateReady.length;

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
