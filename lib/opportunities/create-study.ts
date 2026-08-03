import { prisma } from "@/lib/prisma";
import { parseOpportunityCatalogCsv } from "./catalog";
import { selectStratifiedSample } from "./sampler";

export type CreateOpportunityStudyInput = {
  batchId: string;
  projectId: string;
  userId: string;
  name: string;
  csvText: string;
  sourceFileName: string;
  sourceHash: string;
  sourcePdfUrl: string;
  seed: string;
  targetCount: 30;
};

export class OpportunityStudyInputError extends Error {}

export async function createOpportunityStudy(
  input: CreateOpportunityStudyInput
): Promise<{ batchId: string; selectedCodes: string[] }> {
  const products = parseOpportunityCatalogCsv(input.csvText);
  if (products.length < input.targetCount) {
    throw new OpportunityStudyInputError(`O CSV precisa ter pelo menos ${input.targetCount} produtos.`);
  }

  const uniqueProducts = new Map<string, (typeof products)[number]>();
  for (const product of products) {
    if (product.code && !uniqueProducts.has(product.code)) uniqueProducts.set(product.code, product);
  }
  if (uniqueProducts.size < input.targetCount) {
    throw new OpportunityStudyInputError(
      `O CSV precisa ter pelo menos ${input.targetCount} codigos de produto unicos e preenchidos.`
    );
  }

  const selected = selectStratifiedSample([...uniqueProducts.values()], input.targetCount, input.seed);
  const manifest = selected.map(({ code, sampleOrder, stratum, sampleReason }) => ({
    sourceCode: code,
    sampleOrder,
    stratum,
    sampleReason
  }));

  await prisma.$transaction(async (tx) => {
    await tx.sourcingBatch.create({
      data: {
        id: input.batchId,
        projectId: input.projectId,
        userId: input.userId,
        name: input.name,
        targetCount: input.targetCount,
        status: "draft",
        marketplace: "mercado_livre",
        studyType: "catalog_opportunity",
        sampleSeed: input.seed,
        sampleStrategy: "stratified_brand_segment_v1",
        sampleManifest: JSON.stringify(manifest),
        sourceFileName: input.sourceFileName,
        sourceHash: input.sourceHash,
        // Compatibilidade com o schema legado: este campo armazena o caminho
        // opaco no bucket privado, e nunca uma URL publica.
        sourcePdfUrl: input.sourcePdfUrl,
        items: {
          create: selected.map((product) => ({
            inputName: product.name || product.code,
            rawRow: JSON.stringify({
              code: product.code,
              name: product.name,
              brand: product.brand,
              segment: product.segment,
              garmentType: product.garmentType,
              fabricLine: product.fabricLine,
              sizes: product.sizes,
              colors: product.colors,
              sourcePhotoRef: product.sourcePhotoRef,
              sourcePage: product.sourcePage,
              notes: product.notes
            }),
            score: null,
            sourceCode: product.code,
            brand: product.brand,
            segment: product.segment,
            garmentType: product.garmentType,
            fabricLine: product.fabricLine,
            sizesJson: JSON.stringify(product.sizes),
            colorsJson: JSON.stringify(product.colors),
            sourcePhotoRef: product.sourcePhotoRef,
            sourcePage: product.sourcePage
          }))
        }
      }
    });
  });

  return { batchId: input.batchId, selectedCodes: manifest.map((entry) => entry.sourceCode) };
}
