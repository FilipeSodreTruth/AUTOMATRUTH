import { NextResponse } from "next/server";
import { calculateMlPricingScenario } from "@/lib/ml-pricing-scenarios";
import { fromJsonString } from "@/lib/json";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { parseUiSellerReputation } from "@/lib/ml-pricing-context";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { currentProductCost } from "@/lib/pricing-current-cost";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }
  if (isCliente(user)) {
    return NextResponse.json(
      { ok: false, error: "Recurso indisponível para contas cliente." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null) as {
    desiredMarginPercent?: unknown;
    buyerFreeShipping?: unknown;
    listingTypeId?: unknown;
    allowUnconfirmedCategory?: unknown;
  } | null;

  const desiredMarginPercent = Number(body?.desiredMarginPercent);
  if (body?.desiredMarginPercent == null || !Number.isFinite(desiredMarginPercent) || desiredMarginPercent < 0 || desiredMarginPercent >= 100) {
    return NextResponse.json({ ok: false, error: "Margem alvo inválida." }, { status: 400 });
  }

  const result = await prisma.pricingProductResult.findUnique({
    include: { pricingRun: { include: { project: true } }, productReview: true },
    where: { id }
  });
  const canSimulate = result && (result.pricingRun.project
    ? await ensureProjectAccess(user, result.pricingRun.project)
    : isAdmin(user) || result.pricingRun.userId === user.id);
  if (!result || !canSimulate) {
    return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  }
  const cost = currentProductCost(result.productReview, result.cost);
  if (!result.categoryId || cost == null) {
    return NextResponse.json({ ok: false, error: "Produto sem categoria ou custo." }, { status: 422 });
  }

  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  if (!approvalEligible && body?.allowUnconfirmedCategory !== true) {
    return NextResponse.json(
      { ok: false, error: "Confirme a categoria do Mercado Livre antes de calcular o cupom." },
      { status: 422 }
    );
  }

  const raw = fromJsonString<Record<string, unknown>>(
    result.productReview?.rawSpreadsheetData || result.rawInput,
    {}
  );
  const listingTypeId = body?.listingTypeId === "gold_special" ? "gold_special" : "gold_pro";
  const buyerFreeShipping = Boolean(body?.buyerFreeShipping);
  const initialPrice = result.suggestedPrice ?? result.currentPrice ?? Math.max(cost * 2, 10);

  // Premissa do dono, NAO confirmada na documentacao do ML: a comissao incide
  // sobre o preco ja com o desconto do cupom.
  const scenario = await calculateMlPricingScenario({
    categoryId: result.categoryId,
    listingTypeId,
    initialPrice,
    cost,
    taxPercent: result.taxPercent || 0,
    extraPercent: result.extraPercent || 0,
    extraFixedFee: result.extraFixedFee || 0,
    buyerFreeShipping,
    dimensions: readMlPackageDimensions(raw),
    sellerReputation: parseUiSellerReputation(result.pricingRun.sellerReputation),
    desiredMarginPercent
  });

  return NextResponse.json({ ok: true, approvalEligible, scenario });
}
