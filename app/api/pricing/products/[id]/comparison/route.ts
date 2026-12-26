import { NextResponse } from "next/server";
import { getSessionUser, isCliente } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { currentProductCost } from "@/lib/pricing-current-cost";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { persistedPresentation } from "@/lib/pricing-saved-presentation";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";

const markets = ["mercado_livre", "shopee", "tiktok"] as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false }, { status: 403 });
  const project = await getCurrentProject(user);
  const { id } = await params;
  const product = project && await prisma.productReview.findFirst({
    where: { id, projectId: project.id, status: { not: "prohibited" },
      OR: [{ relationType: null }, { relationType: { not: "variation" } }] },
    select: { cost: true, rawSpreadsheetData: true }
  });
  if (!project || !product) return NextResponse.json({ ok: false }, { status: 404 });

  const current = currentProductCost(product, null);
  const cost = current != null && current > 0 ? current : null;
  const projectId = project.id;
  // Uma rodada parcial de outros produtos não substitui a última decisão deste cartão.
  const [config, results] = await Promise.all([
    prisma.projectMarketplaceConfig.findUnique({
      where: { projectId_marketplace: { projectId, marketplace: "shopee" } },
      select: { sellerType: true }
    }),
    Promise.all(markets.map(marketplace => prisma.pricingProductResult.findFirst({
      where: { productReviewId: id, pricingRun: { projectId, marketplace } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        status: true, error: true, createdAt: true, cost: true, suggestedPrice: true,
        categoryStatus: true, listingTypeId: true, desiredMarginPercent: true,
        taxPercent: true, extraPercent: true, extraFixedFee: true,
        marketplaceFeeAmount: true, fixedFeeAmount: true, shippingCostAmount: true,
        rawMarketplaceFee: true, pricingRun: { select: { sellerType: true } }
      }
    })))
  ]);

  const rows = markets.map((market, i) => {
    const r = results[i];
    const row = {
      market, date: r?.createdAt ?? null, price: null, profit: null, margin: null,
      target: r?.desiredMarginPercent ?? null, changed: false, listing: null
    };
    if (!r) return { ...row, reason: "Sem cálculo" };
    const price = r.suggestedPrice;
    if (r.status !== "ok" || r.error || price == null || price <= 0) {
      return { ...row, reason: "Recalcule o preço" };
    }
    if (market === "shopee" && r.pricingRun.sellerType && r.pricingRun.sellerType !== (config?.sellerType ?? "cnpj")) {
      return { ...row, reason: "Tipo de vendedor alterado" };
    }
    if (r.marketplaceFeeAmount == null || r.shippingCostAmount == null) {
      return { ...row, reason: "Cotação incompleta" };
    }
    const saved = { ...row, price, changed: cost != null && cost !== r.cost };
    if (cost == null) return { ...saved, reason: "Sem custo" };
    if (market === "mercado_livre") {
      if (!isConfirmedMlPricingCategory(r.categoryStatus)) return { ...saved, reason: "Confirme a categoria" };
      // No ML a tarifa fixa já faz parte de marketplaceFeeAmount.
      const { profit } = toPricingDecision({ ...r, cost, competitorCount: 0, competitorAverage: null, competitivenessStatus: null });
      return { ...saved, profit, listing: r.listingTypeId,
        margin: profit == null ? null : Math.round(profit * 10000 / price) / 100 };
    }
    const values = persistedPresentation({ ...r, cost });
    return { ...saved, profit: values?.profitCents == null ? null : values.profitCents / 100,
      margin: values?.marginBps == null ? null : values.marginBps / 100 };
  });
  return NextResponse.json({ ok: true, cost, rows }, { headers: { "Cache-Control": "private, no-store" } });
}
