import { normalizeName } from "@/lib/utils";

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
