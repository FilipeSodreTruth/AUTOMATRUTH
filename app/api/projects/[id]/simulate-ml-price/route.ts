import { NextResponse } from "next/server";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { parseUiSellerReputation, type UiSellerReputation } from "@/lib/ml-pricing-context";
import {
  calculateMlPricingScenario,
  evaluateMlPriceScenario
} from "@/lib/ml-pricing-scenarios";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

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
  const weightG = readPositiveNumber(body.weightG);
  const heightCm = readPositiveNumber(body.heightCm);
  const widthCm = readPositiveNumber(body.widthCm);
  const lengthCm = readPositiveNumber(body.lengthCm);
  const categoryId = typeof body.categoryId === "string" ? body.categoryId.trim() : "";
  const marginPercent = readNonNegativeNumber(body.marginPercent);
  // Modo "preco fixo": o operador digita o preco de venda e o retorno traz a
  // margem daquele preco (mesma ideia do ProductSimulator da precificacao
  // avulsa). Sem "price", segue o modo original: margem desejada -> preco.
  const price = readPositiveNumber(body.price);
  const taxPercent = readOptionalNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);

  if (
    cost == null || weightG == null || heightCm == null || widthCm == null || lengthCm == null ||
    !categoryId ||
    (price == null && marginPercent == null) ||
    taxPercent == null || extraPercent == null || extraFixedFee == null
  ) {
    return NextResponse.json(
      { ok: false, error: "Preencha custo, peso, dimensões, categoria e taxas com valores válidos." },
      { status: 400 }
    );
  }

  const listingTypeId: "gold_special" | "gold_pro" =
    body.listingTypeId === "gold_pro" ? "gold_pro" : "gold_special";
  const buyerFreeShipping = body.buyerFreeShipping === true;
  const sellerReputation: UiSellerReputation = parseUiSellerReputation(body.sellerReputation);

  const connection = await getMlConnectionStatus();
  if (!connection.connected) {
    return NextResponse.json(
      { ok: false, error: "Mercado Livre não conectado. Conecte em /settings antes de simular." },
      { status: 400 }
    );
  }

  const scenarioInput = {
    categoryId,
    listingTypeId,
    cost,
    taxPercent,
    extraPercent,
    extraFixedFee,
    buyerFreeShipping,
    // A API de frete do ML exige centimetros/gramas inteiros no formato
    // "AlturaxLarguraxComprimento,Peso" (mesma regra de
    // lib/ml-package-dimensions.ts:readMlPackageDimensions) - arredonda pra
    // cima nas dimensoes lineares (nunca subestima a embalagem) e pro
    // inteiro mais proximo no peso.
    dimensions: {
      heightCm: Math.ceil(heightCm),
      widthCm: Math.ceil(widthCm),
      lengthCm: Math.ceil(lengthCm),
      // Nunca 0: um peso fracionario (ex. "0,25") arredondaria pra 0, que a
      // API do ML tambem rejeita como formato invalido.
      weightG: Math.max(1, Math.round(weightG))
    },
    sellerReputation
  };

  const scenario = price != null
    ? await evaluateMlPriceScenario({ ...scenarioInput, price })
    : await calculateMlPricingScenario({
      ...scenarioInput,
      initialPrice: Math.max(cost * 2, 10),
      desiredMarginPercent: marginPercent!
    });

  return NextResponse.json({ ok: true, scenario });
}
