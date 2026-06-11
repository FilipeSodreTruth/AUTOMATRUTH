import { buildBlingCsv } from "@/lib/bling-export";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const exportableProducts = await prisma.productReview.findMany({
    where: {
      OR: [
        { status: "ai_generated" },
        { status: "ai_approved" },
        { status: "ready_to_export" },
        { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
      ]
    },
    include: {
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true
    },
    orderBy: { createdAt: "asc" }
  });

  const parentSkus = exportableProducts.map((product) => product.sku).filter((sku): sku is string => Boolean(sku));
  const variations = parentSkus.length
    ? await prisma.productReview.findMany({
        where: {
          relationType: "variation",
          parentSku: { in: parentSkus }
        },
        include: {
          aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
          decisions: { orderBy: { createdAt: "desc" }, take: 1 },
          candidates: true
        },
        orderBy: { createdAt: "asc" }
      })
    : [];
  const variationsByParent = new Map<string, typeof variations>();
  for (const variation of variations) {
    if (!variation.parentSku) continue;
    variationsByParent.set(variation.parentSku, [...(variationsByParent.get(variation.parentSku) ?? []), variation]);
  }

  const products = exportableProducts.flatMap((product) => [product, ...(product.sku ? variationsByParent.get(product.sku) ?? [] : [])]);
  const csv = buildBlingCsv(products);
  const date = new Date().toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename=\"bling-curadoria-${date}.csv\"`
    }
  });
}
