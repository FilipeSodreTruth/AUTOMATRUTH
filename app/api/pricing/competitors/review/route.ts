import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  }

  const payload = await request.json();
  const productResultId = String(payload.productResultId || "");
  const validCompetitorIds = new Set<string>((Array.isArray(payload.validCompetitorIds) ? payload.validCompetitorIds : []).map(String));

  if (!productResultId) {
    return NextResponse.json({ ok: false, error: "productResultId obrigatorio." }, { status: 400 });
  }

  const result = await prisma.pricingProductResult.findUnique({
    where: { id: productResultId },
    include: {
      competitors: true,
      pricingRun: { include: { project: true } }
    }
  });
  if (!result) {
    return NextResponse.json({ ok: false, error: "Resultado de precificacao nao encontrado." }, { status: 404 });
  }
  const canReview = result.pricingRun.project
    ? (await ensureProjectAccess(user, result.pricingRun.project))
    : isAdmin(user) || result.pricingRun.userId === user.id;
  if (!canReview) {
    return NextResponse.json({ ok: false, error: "Resultado de precificacao nao encontrado." }, { status: 404 });
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.pricingCompetitor.updateMany({
      where: { pricingProductResultId: productResultId },
      data: { isValidForPricing: false, reviewStatus: "invalid", reviewedAt: now }
    }),
    prisma.pricingCompetitor.updateMany({
      where: { id: { in: Array.from(validCompetitorIds) }, pricingProductResultId: productResultId },
      data: { isValidForPricing: true, reviewStatus: "valid", reviewedAt: now }
    })
  ]);

  const validCompetitors = result.competitors.filter((competitor) => validCompetitorIds.has(competitor.id));
  const prices = validCompetitors
    .map((competitor) => competitor.price)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);

  const competitorAverage = average(prices);
  const competitorMin = prices.length ? Math.min(...prices) : null;
  const competitorMax = prices.length ? Math.max(...prices) : null;
  const referencePrice = result.currentPrice ?? result.suggestedPrice;
  const differenceAmount = referencePrice !== null && referencePrice !== undefined && competitorAverage !== null ? referencePrice - competitorAverage : null;
  const differencePercent = differenceAmount !== null && competitorAverage ? (differenceAmount / competitorAverage) * 100 : null;

  const updated = await prisma.pricingProductResult.update({
    where: { id: productResultId },
    data: {
      competitorAverage,
      competitorMin,
      competitorMax,
      competitorCount: prices.length,
      differenceAmount,
      differencePercent,
      competitivenessStatus: classifyCompetitiveness(differencePercent, prices.length)
    }
  });

  if (result.productReviewId) {
    await prisma.productReview.update({
      where: { id: result.productReviewId },
      data: {
        ...(result.suggestedPrice !== null && result.suggestedPrice !== undefined
          ? { mlSuggestedPrice: result.suggestedPrice }
          : {}),
        mlCompetitorAverage: competitorAverage,
        ...(result.shippingCostAmount !== null && result.shippingCostAmount !== undefined
          ? { mlShippingCost: result.shippingCostAmount }
          : {}),
        ...(result.marketplaceFeePercent !== null && result.marketplaceFeePercent !== undefined
          ? { mlFeePercent: result.marketplaceFeePercent }
          : {}),
        mlPricedAt: now
      }
    });
  }

  return NextResponse.json({ ok: true, result: updated });
}

function average(values: number[]) {
  return values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100 : null;
}

function classifyCompetitiveness(differencePercent: number | null, competitorCount: number) {
  if (!competitorCount) return "Sem concorrente aprovado";
  if (differencePercent === null) return "Sem preco atual";
  if (differencePercent > 5) return "Acima do mercado";
  if (differencePercent < -5) return "Abaixo do mercado";
  return "Dentro da media";
}
