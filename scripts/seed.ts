import { prisma } from "../lib/prisma";
import { toJsonString } from "../lib/json";
import { candidatesFromPayload, productDataFromPayload } from "../lib/ml-import";
import { mockImportPayload } from "./mock-payload";

async function main() {
  const productData = productDataFromPayload(mockImportPayload);
  const candidates = candidatesFromPayload(mockImportPayload);
  const existing = await prisma.productReview.findFirst({ where: { rowId: productData.rowId, projectId: null }, select: { id: true } });
  const product = existing
    ? await prisma.productReview.update({ where: { id: existing.id }, data: { ...productData, candidates: { deleteMany: {}, create: candidates } } })
    : await prisma.productReview.create({ data: { ...productData, candidates: { create: candidates } } });
  await prisma.aiGeneration.create({
    data: {
      productReviewId: product.id,
      titleSeo: "Kit Filtro de Agua Marca Exemplo 3 Pecas Original",
      descriptionHtml: "<h2>Kit Filtro de Agua Marca Exemplo</h2><p>Produto revisado para cadastro com dados validados pelo operador.</p><ul><li>Compativel com uso residencial</li><li>Pacote com 3 pecas</li></ul>",
      status: "ai_generated",
      rawResponse: toJsonString({ mock: true })
    }
  });
}

main().finally(() => prisma.$disconnect());
