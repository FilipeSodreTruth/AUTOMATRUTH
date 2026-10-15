import { prisma } from "@/lib/prisma";
import { latestResultPerProduct } from "@/lib/pricing-sheet";
import { withCurrentProductCost, withCurrentScenarioCost } from "@/lib/pricing-current-cost";

const HISTORY_PAGE_SIZE = 500;

export async function latestResultsForMarketplace(
  projectId: string,
  marketplace: string
) {
  const selected = new Map<string, {
    id: string;
    productReviewId: string | null;
    sku: string | null;
    productName: string;
    suggestedPrice: number | null;
    createdAt: Date;
  }>();
  let cursor: string | undefined;

  // Paginação leve: primeiro busca só os campos necessários para escolher o
  // resultado mais recente por produto; os cenários são carregados apenas dos
  // resultados que entram na planilha.
  for (;;) {
    const page = await prisma.pricingProductResult.findMany({
      where: { pricingRun: { projectId, marketplace } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORY_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        productReviewId: true,
        sku: true,
        productName: true,
        suggestedPrice: true,
        createdAt: true
      }
    });
    if (!page.length) break;
    for (const result of page) {
      const key = result.productReviewId || result.sku || result.productName;
      const current = selected.get(key);
      if (!current || (current.suggestedPrice == null && result.suggestedPrice != null)) {
        selected.set(key, result);
      }
    }
    if (page.length < HISTORY_PAGE_SIZE) break;
    cursor = page[page.length - 1].id;
  }

  const ids = [...selected.values()].map((result) => result.id);
  if (!ids.length) return [];
  const results = await prisma.pricingProductResult.findMany({
    where: { id: { in: ids } },
    include: {
      productReview: { select: { cost: true, rawSpreadsheetData: true } },
      scenarios: true,
      // sellerType da rodada: vendedor CPF com mais de 450 pedidos paga R$3 a mais na Shopee.
      pricingRun: { select: { sellerType: true } },
      marketplacePriceApprovals: {
        where: { status: "approved" },
        select: {
          approvedPriceCents: true,
          pricingListingScenario: { select: { listingTypeId: true, buyerShippingStatus: true } }
        }
      }
    }
  });
  // O preco aprovado na tela (inclusive o editado a mao) e o que vale: sem isso a
  // planilha mostrava o sugerido recalculado pela margem desejada.
  return latestResultPerProduct(results.map(({ marketplacePriceApprovals, ...saved }) => {
    const current = withCurrentProductCost(saved);
    const result = { ...current, scenarios: (current.scenarios ?? []).map(scenario => withCurrentScenarioCost(scenario, current.cost)) };
    const approval = marketplacePriceApprovals[0];
    if (!approval) return result;
    const scenario = approval.pricingListingScenario;
    return {
      ...result,
      approvedPrice: approval.approvedPriceCents / 100,
      ...(scenario ? {
        listingTypeId: scenario.listingTypeId,
        buyerFreeShipping: scenario.buyerShippingStatus === "free"
      } : {})
    };
  }));
}
