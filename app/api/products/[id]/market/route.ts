import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import {
  FREE_SHIPPING_THRESHOLD,
  chargeableWeightKg,
  estimateShippingCost,
  fetchCompetitorPricing,
  fetchListingFee,
  fetchRealShippingCost,
  parseDimCm,
  parseWeightKg
} from "@/lib/ml-market";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Inteligencia de mercado de um produto casado: preco de concorrentes (catalogo),
// comissao real do ML e atributos obrigatorios da categoria. Tudo via meliFetch.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: {
      project: true,
      candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }] },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 }
    }
  });
  if (!product || !product.project || !canAccessProject(user, product.project)) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  }

  // Anuncio em uso (decisao) ou o melhor candidato.
  const decisionCandidateId = product.decisions[0]?.candidateId ?? null;
  const candidate =
    (decisionCandidateId ? product.candidates.find((item) => item.id === decisionCandidateId) : null) ?? product.candidates[0] ?? null;

  if (!candidate) {
    return NextResponse.json({ ok: true, hasMatch: false });
  }

  const mlProductId = candidate.mlProductId;
  const categoryId = candidate.categoryId;
  const price = product.price ?? candidate.price ?? null;

  // Peso/dimensoes da planilha -> peso considerado -> estimativa de frete (fallback).
  const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const weightKg = parseWeightKg(raw.PesoBruto ?? raw.PesoLiquido ?? raw.Peso);
  const chargeable = chargeableWeightKg(weightKg, parseDimCm(raw.Altura), parseDimCm(raw.Largura), parseDimCm(raw.Profundidade));
  const shippingEstimate = estimateShippingCost(chargeable);

  const [pricing, classico, premium] = await Promise.all([
    mlProductId ? fetchCompetitorPricing(mlProductId) : Promise.resolve(null),
    categoryId && price ? fetchListingFee(categoryId, price, "gold_special") : Promise.resolve(null),
    categoryId && price ? fetchListingFee(categoryId, price, "gold_pro") : Promise.resolve(null)
  ]);

  // Frete REAL do ML lido de anuncios concorrentes do mesmo produto (mais preciso
  // que a tabela por peso). Fallback: estimativa por peso.
  const competitorItemIds = (pricing?.samples ?? []).map((sample) => sample.itemId);
  const realShipping = competitorItemIds.length ? await fetchRealShippingCost(competitorItemIds) : null;
  const shippingValue = realShipping ?? shippingEstimate;

  return NextResponse.json({
    ok: true,
    hasMatch: true,
    candidateTitle: candidate.title ?? candidate.name ?? null,
    categoryName: candidate.categoryName ?? null,
    price,
    pricing,
    fees: {
      classico: classico ? { commission: classico.saleFeeAmount, percentage: classico.percentage } : null,
      premium: premium ? { commission: premium.saleFeeAmount, percentage: premium.percentage } : null
    },
    shipping: {
      threshold: FREE_SHIPPING_THRESHOLD,
      mandatory: price != null && price >= FREE_SHIPPING_THRESHOLD,
      weightKg: weightKg != null ? Number(weightKg.toFixed(2)) : null,
      chargeableKg: chargeable != null ? Number(chargeable.toFixed(2)) : null,
      estimate: shippingEstimate,
      real: realShipping,
      value: shippingValue,
      source: realShipping != null ? "real" : "estimate"
    }
  });
}
