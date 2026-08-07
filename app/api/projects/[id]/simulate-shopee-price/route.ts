import { NextResponse } from "next/server";
import { moneyToCents, percentToBasisPoints } from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { findMinimumShopeePrice, type ShopeeSellerType } from "@/lib/shopee-pricing";
import { parseBrazilianNumber } from "@/lib/utils";

const SHOPEE_SELLER_TYPES = new Set<ShopeeSellerType>([
  "cnpj",
  "cpf_under_450",
  "cpf_over_450"
]);

function readPositiveNumber(value: unknown): number | null {
  if (typeof value === "string" && (!value.trim() || !/[\d]/.test(value))) {
    return null;
  }
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function readNonNegativeNumber(value: unknown): number | null {
  if (typeof value === "string" && (!value.trim() || !/[\d]/.test(value))) {
    return null;
  }
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

/**
 * Como readNonNegativeNumber, mas ausência/branco não é erro: significa "0".
 * Usado nos campos opcionais (taxPercent/extraPercent/extraFixedFee) que os
 * modais sempre iniciam em branco (nunca herdam do painel).
 */
function readOptionalNonNegativeNumber(value: unknown): number | null {
  if (value === undefined || value === null) return 0;
  if (typeof value === "string" && !value.trim()) return 0;
  if (typeof value === "string" && !/[\d]/.test(value)) return null;
  const parsed = parseBrazilianNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

function readSellerType(value: unknown): ShopeeSellerType | null {
  return SHOPEE_SELLER_TYPES.has(value as ShopeeSellerType) ? (value as ShopeeSellerType) : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto não encontrado." }, { status: 404 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  const cost = readPositiveNumber(body.cost);
  const marginPercent = readNonNegativeNumber(body.marginPercent);
  const taxPercent = readOptionalNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);

  if (
    cost == null || marginPercent == null ||
    taxPercent == null || extraPercent == null || extraFixedFee == null
  ) {
    return NextResponse.json(
      { ok: false, error: "Preencha custo, margem e taxas com valores válidos." },
      { status: 400 }
    );
  }

  let sellerType = readSellerType(body.sellerType);
  if (!sellerType) {
    const config = await prisma.projectMarketplaceConfig.findUnique({
      where: { projectId_marketplace: { projectId: id, marketplace: "shopee" } }
    });
    sellerType = readSellerType(config?.sellerType) ?? "cnpj";
  }

  try {
    const scenario = findMinimumShopeePrice({
      costCents: moneyToCents(cost, "cost"),
      sellerType,
      desiredMarginBps: percentToBasisPoints(marginPercent, "marginPercent"),
      taxBps: percentToBasisPoints(taxPercent, "taxPercent"),
      extraPercentBps: percentToBasisPoints(extraPercent, "extraPercent"),
      extraFixedCents: moneyToCents(extraFixedFee, "extraFixedFee")
    });
    return NextResponse.json({ ok: true, scenario });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    throw error;
  }
}
