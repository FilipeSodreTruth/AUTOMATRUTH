import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { fetchCategoryTrends } from "@/lib/ml-market";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

const norm = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ");

// Todas as palavras (>2 letras) do termo aparecem no titulo?
function coveredBy(title: string, term: string) {
  const words = norm(term).split(/\s+/).filter((word) => word.length > 2);
  if (!words.length) return false;
  return words.every((word) => title.includes(word));
}

// SEO do titulo: buscas em alta da categoria + atributos-chave do catalogo,
// marcando o que o titulo atual ja cobre e o que falta.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: {
      project: true,
      candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }] },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 }
    }
  });
  if (!product || !product.project || !(await ensureProjectAccess(user, product.project))) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  }

  const decisionCandidateId = product.decisions[0]?.candidateId ?? null;
  const candidate =
    (decisionCandidateId ? product.candidates.find((item) => item.id === decisionCandidateId) : null) ?? product.candidates[0] ?? null;
  const categoryId = candidate?.categoryId ?? null;

  const currentTitle = product.aiGenerations[0]?.titleSeo || product.originalName || "";
  const titleNorm = norm(currentTitle);

  const trends = categoryId ? await fetchCategoryTrends(categoryId) : [];
  const trendCoverage = trends.map((term) => ({ term, present: coveredBy(titleNorm, term) }));

  // Atributos-chave do catalogo (marca, modelo, etc.) que deveriam estar no titulo.
  const KEY_ATTRS = ["BRAND", "MODEL", "LINE", "COLOR", "VOLTAGE", "CAPACITY", "MODEL_DETAIL"];
  const attrs = fromJsonString<any[]>(candidate?.attributes, []) || [];
  const keyAttributes = attrs
    .filter((attr) => KEY_ATTRS.includes(String(attr?.id)) && attr?.value_name)
    .map((attr) => ({ name: String(attr.name ?? attr.id), value: String(attr.value_name), present: titleNorm.includes(norm(String(attr.value_name))) }));

  const suggestions = [
    ...keyAttributes.filter((attr) => !attr.present).map((attr) => attr.value),
    ...trendCoverage.filter((trend) => !trend.present).map((trend) => trend.term)
  ].slice(0, 5);

  return NextResponse.json({
    ok: true,
    hasCategory: Boolean(categoryId),
    currentTitle,
    titleLength: currentTitle.length,
    trends: trendCoverage,
    keyAttributes,
    suggestions
  });
}
