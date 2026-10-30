// Simulacao de UM produto da varredura, nos quatro cenarios de anuncio.
//
// A decisao de frete e de tipo de anuncio e POR PRODUTO, nao da rodada: um item
// barato costuma fechar melhor com o comprador pagando o frete, e um mais caro
// so fecha com frete gratis - que acima do piso do ML nem e opcional. Ver os
// quatro lado a lado responde "vendo com frete gratis ou nao?" sem ficar
// alternando um botao e perdendo a comparacao.
//
// Custa 4 cotacoes oficiais, por isso e sob demanda (o operador abre o produto),
// e nao no calculo da rodada inteira.

import { NextRequest, NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { ensureDimensionForCategory } from "@/lib/opportunities/category-dimensions";
import { marketBand } from "@/lib/opportunities/market-band";
import { hasManualScanSelection } from "@/lib/opportunities/scan-selection";
import { calculateMlPricingScenario } from "@/lib/ml-pricing-scenarios";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";
import type { UiSellerReputation } from "@/lib/ml-pricing-context";

export const dynamic = "force-dynamic";

const CENARIOS = [
  { chave: "classico_comprador", tipo: "Clássico", frete: "Comprador paga", listingTypeId: "gold_special" as const, buyerFreeShipping: false },
  { chave: "classico_gratis", tipo: "Clássico", frete: "Frete grátis", listingTypeId: "gold_special" as const, buyerFreeShipping: true },
  { chave: "premium_comprador", tipo: "Premium", frete: "Comprador paga", listingTypeId: "gold_pro" as const, buyerFreeShipping: false },
  { chave: "premium_gratis", tipo: "Premium", frete: "Frete grátis", listingTypeId: "gold_pro" as const, buyerFreeShipping: true }
];

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function numero(value: string | null, padrao: number, min: number, max: number) {
  const parsed = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : padrao;
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  // Mesma regra da tela: interno com acesso ao projeto simula; cliente nao.
  if (isCliente(user)) return jsonError("Sem acesso a simulacao.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  const params = request.nextUrl.searchParams;
  const desiredMarginPercent = numero(params.get("margem"), 20, 0, 95);
  const taxPercent = numero(params.get("imposto"), 6, 0, 50);
  const extraFixedFee = numero(params.get("encargo"), 0, 0, 100_000);
  const sellerReputation = (params.get("reputacao") || "green") as UiSellerReputation;

  const item = await prisma.sourcingItem.findFirst({
    // Sem filtro por userId: a rodada e do projeto, nao de quem importou o CSV.
    where: { id, batch: { projectId: project.id, studyType: SCAN_STUDY_TYPE } },
    select: {
      id: true, inputName: true, cost: true, categoryId: true,
      comparables: {
        select: {
          id: true, title: true, price: true, permalink: true, position: true,
          included: true, fullShipping: true, freeShipping: true, sponsored: true, sellerId: true, rawData: true, reviewedAt: true
        }
      }
    }
  });
  if (!item) return jsonError("Produto nao encontrado nesta varredura.", 404);
  if (!item.cost) return jsonError("Produto sem custo na planilha.", 422);

  const dimensao = await ensureDimensionForCategory(item.categoryId);
  if (!dimensao) return jsonError("Categoria sem peso/dimensao - o frete nao pode ser cotado.", 422);

  const mercado = marketBand(item.comparables, 10, item.inputName, hasManualScanSelection(item.comparables));
  const mediana = mercado.summary?.median ?? item.cost * 2;

  const cenarios = await Promise.all(CENARIOS.map(async (cenario) => {
    const r = await calculateMlPricingScenario({
      categoryId: String(item.categoryId).trim(),
      listingTypeId: cenario.listingTypeId,
      initialPrice: mediana,
      cost: item.cost!,
      desiredMarginPercent,
      taxPercent,
      extraPercent: 0,
      extraFixedFee,
      buyerFreeShipping: cenario.buyerFreeShipping,
      dimensions: dimensao,
      sellerReputation
    }).catch(() => null);

    const disponivel = r?.suggestedPrice != null && r.quoteConfidence === "official";
    return {
      chave: cenario.chave,
      tipo: cenario.tipo,
      frete: cenario.frete,
      disponivel,
      // Frete gratis e OBRIGATORIO acima do piso do ML: o cenario "comprador paga"
      // simplesmente nao existe la, e dizer isso e mais util que "indisponivel".
      motivo: disponivel ? null : (r?.missingContext ?? "cotação indisponível"),
      precoAlvo: r?.suggestedPrice ?? null,
      comissao: r?.saleFeeAmount ?? null,
      comissaoPercent: r?.percentageFee ?? null,
      frotaEnvio: r?.shippingCostAmount ?? null,
      imposto: r?.taxAmount ?? null,
      encargo: r?.extraFeeAmount ?? null,
      voceRecebe: r?.netReceivable ?? null,
      lucro: r?.netProfit ?? null,
      margem: r?.netMarginPercent ?? null
    };
  }));

  return NextResponse.json({
    ok: true,
    produto: { id: item.id, nome: item.inputName, custo: item.cost },
    dimensao,
    mercado: mercado.summary
      ? { min: mercado.summary.min, mediana: mercado.summary.median, max: mercado.summary.max, naFaixa: mercado.bandSize }
      : null,
    cenarios
  });
}
