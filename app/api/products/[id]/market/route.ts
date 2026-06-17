import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { fetchCompetitorPricing, fetchListingFee, fetchRequiredAttributes } from "@/lib/ml-market";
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

  const [pricing, fee, requiredAttrs] = await Promise.all([
    mlProductId ? fetchCompetitorPricing(mlProductId) : Promise.resolve(null),
    categoryId && price ? fetchListingFee(categoryId, price) : Promise.resolve(null),
    categoryId ? fetchRequiredAttributes(categoryId) : Promise.resolve(null)
  ]);

  // Quais atributos obrigatorios ja temos preenchidos (do candidato do catalogo
  // + campos da planilha).
  const candidateAttrs = fromJsonString<any[]>(candidate.attributes, []) || [];
  const filledIds = new Set(
    candidateAttrs
      .filter((attr) => attr && (attr.value_name || attr.value_id || (Array.isArray(attr.values) && attr.values.length)))
      .map((attr) => String(attr.id))
  );
  const haveBrand = Boolean(product.brand || candidate.brand);
  const attributes = (requiredAttrs ?? []).map((attr) => {
    const present = filledIds.has(attr.id) || (attr.id === "BRAND" && haveBrand);
    return { id: attr.id, name: attr.name, present };
  });

  return NextResponse.json({
    ok: true,
    hasMatch: true,
    candidateTitle: candidate.title ?? candidate.name ?? null,
    categoryName: candidate.categoryName ?? null,
    price,
    pricing,
    fee: fee ? { ...fee, netReceived: price != null ? Number((price - fee.saleFeeAmount).toFixed(2)) : null } : null,
    attributes,
    attributesMissing: attributes.filter((attr) => !attr.present).map((attr) => attr.name)
  });
}
