import { NextResponse } from "next/server";
import { evaluateMlPriceScenarios } from "@/lib/ml-pricing-scenarios";
import { fromJsonString } from "@/lib/json";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { parseUiSellerReputation } from "@/lib/ml-pricing-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { currentProductCost } from "@/lib/pricing-current-cost";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as {
    price?: unknown;
    buyerFreeShipping?: unknown;
    allowUnconfirmedCategory?: unknown;
  } | null;
  const price = Number(body?.price);
  if (!Number.isFinite(price) || price <= 0) return NextResponse.json({ ok: false, error: "Preço inválido." }, { status: 400 });
  const result = await prisma.pricingProductResult.findUnique({ include: { pricingRun: { include: { project: true } }, productReview: true }, where: { id } });
  const canSimulate = result && (result.pricingRun.project
    ? (await ensureProjectAccess(user, result.pricingRun.project))
    : isAdmin(user) || result.pricingRun.userId === user.id);
  if (!result || !canSimulate) return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  if (!result.categoryId) return NextResponse.json({ ok: false, error: "Produto sem categoria." }, { status: 422 });
  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  if (!approvalEligible && body?.allowUnconfirmedCategory !== true) {
    return NextResponse.json(
      {
        ok: false,
        error: "Confirme a categoria do Mercado Livre antes de simular."
      },
      { status: 422 }
    );
  }
  const raw = fromJsonString<Record<string, unknown>>(result.productReview?.rawSpreadsheetData || result.rawInput, {});
  const cost = currentProductCost(result.productReview, result.cost);
  const common = {
    categoryId: result.categoryId,
    price,
    // Comissao, frete e taxas do ML nao dependem do custo - so lucro e margem
    // dependem. Produto sem custo continua simulando preco normalmente.
    cost: cost ?? 0,
    taxPercent: result.taxPercent || 0,
    extraPercent: result.extraPercent || 0,
    extraFixedFee: result.extraFixedFee || 0,
    buyerFreeShipping: Boolean(body?.buyerFreeShipping),
    dimensions: readMlPackageDimensions(raw),
    sellerReputation: parseUiSellerReputation(result.pricingRun.sellerReputation)
  };
  const quoted = await evaluateMlPriceScenarios(common);
  const scenarios = cost == null
    ? quoted.map((scenario) => ({ ...scenario, netProfit: null, netMarginPercent: null }))
    : quoted;
  return NextResponse.json({ ok: true, approvalEligible, scenarios });
}
