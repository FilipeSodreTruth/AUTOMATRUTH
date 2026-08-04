import { normalizeName } from "@/lib/utils";
import { prisma } from "@/lib/prisma";

export type TitlePatternCandidate = { originalName: string; titleSeo: string };

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "com", "para", "e", "em",
  "a", "o", "as", "os", "um", "uma"
]);

function tokenize(value: string): string[] {
  const normalized = normalizeName(value) ?? "";
  return normalized
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

// Similaridade Jaccard (intersecao/uniao) sobre os tokens significativos dos
// dois nomes. Medidas/numeros curtos (ex.: "7/8", "3/4") viram tokens de 1
// caractere e sao descartados pelo min-length - e exatamente o que deve
// DIFERIR entre produtos parecidos, entao isso e intencional.
function similarity(a: string[], b: string[]): { score: number; shared: number } {
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = [...setA].filter((token) => setB.has(token));
  const union = new Set([...setA, ...setB]).size;
  return { score: union ? shared.length / union : 0, shared: shared.length };
}

// Compara o nome do produto alvo com uma lista de candidatos (produtos ja
// gerados no mesmo projeto) e devolve os `max` mais parecidos, para servirem
// de referencia de PADRAO DE TITULO na geracao de copy (ver lib/ai-copy.ts).
// Exige pelo menos 2 palavras significativas em comum E Jaccard >= 0.5 -
// um match fraco (1 palavra generica coincidente) nao conta.
export function pickTitlePatternExamples(
  targetName: string,
  candidates: TitlePatternCandidate[],
  max = 2
): TitlePatternCandidate[] {
  const targetTokens = tokenize(targetName);
  if (!targetTokens.length) return [];
  return candidates
    .map((candidate) => ({ candidate, ...similarity(targetTokens, tokenize(candidate.originalName)) }))
    .filter((entry) => entry.shared >= 2 && entry.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((entry) => entry.candidate);
}

const USABLE_STATUSES = new Set(["ai_generated", "ai_approved"]);

// Busca ate 500 produtos mais recentes do MESMO projeto (exclui o proprio
// produto e variacoes - titulo de variacao cita cor/medida dela, nao e um
// bom "padrao de familia" pra outro produto, ver spec) cuja geracao mais
// recente tem titulo utilizavel (gerado ou aprovado, NUNCA rejeitado - nao
// propaga um padrao ja identificado como ruim). Aplica a similaridade
// lexical (pickTitlePatternExamples) sobre esse conjunto.
//
// Por que 500 (nao 50): confirmado ao vivo contra producao (projeto MegaAr,
// 259 produtos com titulo ja gerado) que 50 era curto demais - um lote
// grande importado de uma vez tem, ele mesmo, mais de 50 produtos criados
// DEPOIS da familia que a gente queria achar, entao a janela de "50 mais
// recentes" ficava cheia de produtos SEM RELACAO NENHUMA e a familia
// nunca aparecia como candidata. 500 cobre folgado o caso real observado;
// pra projetos MUITO maiores que isso, a mesma limitacao pode reaparecer -
// nesse ponto vale migrar pra abordagem B do spec (embeddings) em vez de
// so aumentar o numero de novo.
export async function findTitlePatternExamples(
  projectId: string | null | undefined,
  targetName: string,
  excludeProductReviewId: string
): Promise<TitlePatternCandidate[]> {
  if (!projectId) return [];
  const rows = await prisma.productReview.findMany({
    where: {
      projectId,
      id: { not: excludeProductReviewId },
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } }
    },
    select: {
      originalName: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, titleSeo: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 500
  });

  const usable: TitlePatternCandidate[] = [];
  for (const row of rows) {
    const generation = row.aiGenerations[0];
    if (!generation || !USABLE_STATUSES.has(generation.status)) continue;
    if (!generation.titleSeo || !generation.titleSeo.trim()) continue;
    usable.push({ originalName: row.originalName, titleSeo: generation.titleSeo });
  }
  return pickTitlePatternExamples(targetName, usable);
}
