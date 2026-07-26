import { NextResponse } from "next/server";
import { evaluateMlPriceScenarios, type MlScenarioDimensions } from "@/lib/ml-pricing-scenarios";
import { fromJsonString } from "@/lib/json";
import { parseBrazilianNumber } from "@/lib/utils";
import { getSessionUser } from "@/lib/session";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";

function dimension(raw: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = parseBrazilianNumber(raw[key] as any);
    if (value != null && value > 0) return value;
  }
  return null;
}

function dimensions(raw: Record<string, unknown>): MlScenarioDimensions | null {
  const heightCm = dimension(raw, ["Altura", "Altura (cm)", "Altura cm", "Altura do Produto Embalado(cm)", "Altura do Produto"]);
  const widthCm = dimension(raw, ["Largura", "Largura (cm)", "Largura cm", "Largura do Produto Embalado(cm)", "Largura do produto"]);
  const lengthCm = dimension(raw, ["Comprimento", "Comprimento (cm)", "Comprimento cm", "Profundidade", "Profundidade (cm)", "Profundidade cm", "Profundidade do produto Embalado(cm)", "Profundidade do produto"]);
  const explicitWeightG = dimension(raw, ["Peso (g)", "Peso g", "Peso padrão (g)", "Peso padrao g"]);
  const weightKg = dimension(raw, ["PesoBruto", "PesoLiquido", "Peso", "Peso bruto (Kg)", "Peso líquido (Kg)"]);
  const weightG = explicitWeightG || (weightKg ? Math.round(weightKg * 1000) : null);
  return heightCm && widthCm && lengthCm && weightG ? { heightCm, widthCm, lengthCm, weightG } : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { price?: unknown; buyerFreeShipping?: unknown } | null;
  const price = Number(body?.price);
  if (!Number.isFinite(price) || price <= 0) return NextResponse.json({ ok: false, error: "Preço inválido." }, { status: 400 });
  const result = await prisma.pricingProductResult.findUnique({ include: { pricingRun: { include: { project: true } }, productReview: true }, where: { id } });
  if (!result || !result.pricingRun.project || !canAccessProject(user, result.pricingRun.project)) return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  if (!result.categoryId || result.cost == null) return NextResponse.json({ ok: false, error: "Produto sem categoria ou custo." }, { status: 422 });
  const raw = fromJsonString<Record<string, unknown>>(result.productReview?.rawSpreadsheetData || result.rawInput, {});
  const buyerFreeShipping = Boolean(body?.buyerFreeShipping) || price >= 79.9;
  const common = { categoryId: result.categoryId, price, cost: result.cost, taxPercent: result.taxPercent || 0, extraPercent: result.extraPercent || 0, extraFixedFee: result.extraFixedFee || 0, buyerFreeShipping, dimensions: dimensions(raw), logistics: { mode: "me2" as const, logisticType: "drop_off" } };
  const scenarios = await evaluateMlPriceScenarios(common);
  return NextResponse.json({ ok: true, scenarios });
}
