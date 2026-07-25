import { prisma } from "@/lib/prisma";

export interface LinkedCompetitorSource {
  catalogProductId?: string;
  mlItemId?: string;
  title?: string;
  // true = decisao "confirmed" (humano ja confirmou este anuncio na curadoria) -
  // pula a validacao por IA. false = vinculo fraco, ainda passa pela validacao.
  skipAiValidation: boolean;
}

const CONFIRMED_DECISIONS = new Set(["confirmed"]);
const WEAK_DECISIONS = new Set(["partial_reference", "visual_reference", "manual_source"]);

// Busca a decisao de curadoria mais recente do produto e, se ela apontar pra um
// MercadoLivreCandidate, devolve um sinal de alta confianca pra achar concorrentes -
// evita repetir a busca por dominio/titulo quando o anuncio ja foi confirmado.
export async function resolveCompetitorSource(productReviewId: string): Promise<LinkedCompetitorSource | null> {
  const decision = await prisma.reviewDecision.findFirst({
    where: { productReviewId },
    orderBy: { createdAt: "desc" },
    include: { candidate: true }
  });
  if (!decision || !decision.candidate) return null;

  const candidate = decision.candidate;
  const title = candidate.title || candidate.name || undefined;

  if (CONFIRMED_DECISIONS.has(decision.decision)) {
    return {
      catalogProductId: candidate.mlProductId ?? undefined,
      mlItemId: candidate.mlItemId ?? undefined,
      title,
      skipAiValidation: true
    };
  }

  if (WEAK_DECISIONS.has(decision.decision)) {
    return {
      catalogProductId: candidate.mlProductId ?? undefined,
      mlItemId: candidate.mlItemId ?? undefined,
      title,
      skipAiValidation: false
    };
  }

  return null;
}
