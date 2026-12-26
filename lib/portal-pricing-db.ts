import { proposalsFor } from "./portal-price-decisions";
import { prisma } from "./prisma";
import { buildShopeeCalculation, buildTikTokCalculation, moneyToCents } from "./marketplace-pricing";
import { markets, visiblePrice, type Price } from "./portal-pricing";

function hundredths(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value / 100 : undefined;
}

function calculated(market: string, price: number, approved: boolean, cost: number | undefined,
  c: Record<string, unknown>): Price {
  return {
    market, price, approved, cost,
    type: typeof c.listingTypeId === "string" ? c.listingTypeId : "",
    margin: hundredths(c.netMarginBps ?? c.marginBps),
    profit: hundredths(c.netProfitCents ?? c.profitCents),
    target: hundredths(c.desiredMarginBps),
    receivable: hundredths(c.netReceivableCents),
    fees: hundredths(c.marketplaceFeeCents ?? c.percentFeeCents),
    fixed: hundredths(c.fixedFeeCents),
    shipping: hundredths(c.shippingCostCents ?? c.sellerShippingCostCents ?? c.shippingServiceFeeCents),
    tax: hundredths(c.taxCents),
    extra: hundredths(c.extraFeeCents ?? (Number(c.extraPercentCents ?? 0) +
      Number(c.calculatedExtraFixedCents ?? c.extraFixedCents ?? 0) + Number(c.cpfExtraCents ?? 0)))
  };
}

export async function portalPrices(projectId: string, fields: string[]) {
  const prices = new Map<string, Price[]>();
  if (!fields.includes("price")) return prices;
  function add(id: string, raw: Price) {
    const row = visiblePrice(raw, fields);
    if (!row || !(row.price > 0)) return;
    if (row.approved && raw.review && fields.includes("price_review")) {
      row.review = raw.review;
      row.variantCount = raw.variantCount;
    }
    const list = prices.get(id) ?? [];
    if (!list.some(x => x.market === row.market && x.type === row.type && x.price === row.price)) list.push(row);
    prices.set(id, list);
  }
  // O retrato da aprovação corresponde ao preço efetivamente aprovado, mesmo após outra rodada.
  const approvals = await proposalsFor(prisma, projectId);
  const reviewing = fields.includes("price_review");
  const decisions = reviewing && approvals.length ? await prisma.portalPriceDecision.findMany({
    where: { version: { in: approvals.map(a => a.version) }, approval: { projectId } },
    select: { version: true, decision: true, comment: true }
  }) : [];
  const byVersion = new Map(decisions.map(d => [d.version, d]));
  for (const a of approvals) {
    if (reviewing && !a.current) continue;
    const row = calculated(a.marketplace, a.approvedPriceCents / 100, true,
      hundredths(a.snapshot.costCents), a.snapshot.calculation ?? {});
    const saved = byVersion.get(a.version);
    row.review = { version: a.version };
    if (saved && (saved.decision === "approved" || saved.decision === "changes")) {
      row.review = { ...saved, decision: saved.decision };
    }
    row.variantCount = a.variantCount;
    add(a.productReviewId, row);
  }
  if (!fields.includes("simulations")) return prices;
  for (const marketplace of Object.keys(markets)) {
    const run = await prisma.pricingRun.findFirst({
      where: { projectId, marketplace, status: "completed" }, orderBy: { createdAt: "desc" },
      select: { sellerType: true, results: {
        where: { status: "ok", productReview: { projectId } },
        select: { productReviewId: true, suggestedPrice: true, simulatedPrice: true, cost: true,
          desiredMarginPercent: true, taxPercent: true, extraPercent: true, extraFixedFee: true,
          shippingCostAmount: true, scenarios: { orderBy: { listingTypeId: "desc" }, select: {
            listingTypeId: true, suggestedPrice: true, netMarginPercent: true, netProfit: true,
            netReceivable: true, marketplaceFeeAmount: true, fixedFeeAmount: true, taxAmount: true,
            shippingCostAmount: true, extraFeeAmount: true
          } } }
      } }
    });
    if (!run) continue;
    for (const r of run.results) {
      const id = r.productReviewId;
      if (!id) continue;
      const target = r.desiredMarginPercent ?? undefined;
      if (marketplace === "mercado_livre") {
        for (const s of r.scenarios) {
          if (!s.suggestedPrice) continue;
          add(id, { market: marketplace, type: s.listingTypeId, approved: false, price: s.suggestedPrice,
            margin: s.netMarginPercent ?? undefined, profit: s.netProfit ?? undefined, target,
            cost: r.cost ?? undefined, receivable: s.netReceivable ?? undefined,
            fees: s.marketplaceFeeAmount ?? undefined, fixed: s.fixedFeeAmount ?? undefined,
            shipping: s.shippingCostAmount ?? undefined, tax: s.taxAmount ?? undefined, extra: s.extraFeeAmount ?? undefined });
        }
        continue;
      }
      const price = r.simulatedPrice ?? r.suggestedPrice;
      if (!price || r.cost === null) continue;
      const calculate = marketplace === "shopee" ? buildShopeeCalculation : buildTikTokCalculation;
      try {
        const values = await calculate({ ...r, pricingRun: run }, moneyToCents(price, "price"), moneyToCents(r.cost, "cost"));
        add(id, { ...calculated(marketplace, price, false, r.cost, values), target });
      } catch {
        // Sem composição confiável, exibir somente o preço salvo.
        add(id, { market: marketplace, price, approved: false, type: "" });
      }
    }
  }
  return prices;
}
