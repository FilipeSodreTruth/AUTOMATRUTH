import { fromJsonString } from "@/lib/json";

// Traduz os codigos de motivo (correspondencias/conflitos/alertas) para texto legivel.
const REASON_LABELS: Record<string, string> = {
  // correspondencias (matches)
  gtin_match: "GTIN igual ao do anuncio",
  marca_match: "marca igual a do anuncio",
  domain_match: "categoria/dominio compativel com o produto",
  // conflitos
  marca_conflitante: "marca da planilha diferente da marca do anuncio",
  gtin_conflitante: "GTIN da planilha diferente do GTIN do anuncio",
  // alertas
  nome_com_baixa_similaridade: "titulo do anuncio pouco parecido com o nome da planilha"
};

export function reasonLabel(code: string) {
  return REASON_LABELS[code] ?? String(code).replace(/_/g, " ");
}

function pct(score?: number | null) {
  if (score === null || score === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

// Monta o "por que" de um anuncio sugerido (para tooltip/hover): score de
// similaridade + correspondencias, conflitos e alertas, uma linha por motivo.
// Explica score baixo / confianca baixa.
export function candidateMatchReason({
  score,
  matches,
  conflicts,
  warnings
}: {
  score?: number | null;
  matches?: unknown;
  conflicts?: unknown;
  warnings?: unknown;
}) {
  // So strings: matches pode conter objetos (deteccao de proibido) - ignoramos.
  const onlyStrings = (value: unknown) => (Array.isArray(value) ? value.filter((i): i is string => typeof i === "string") : []);
  const m = onlyStrings(fromJsonString<unknown[]>(matches, []));
  const c = onlyStrings(fromJsonString<unknown[]>(conflicts, []));
  const w = onlyStrings(fromJsonString<unknown[]>(warnings, []));
  const lines: string[] = [];
  if (score !== null && score !== undefined) lines.push(`Score de similaridade: ${pct(score)}%`);
  for (const item of m) lines.push(`✓ ${reasonLabel(item)}`);
  for (const item of c) lines.push(`Conflito: ${reasonLabel(item)}`);
  for (const item of w) lines.push(`Alerta: ${reasonLabel(item)}`);
  if (lines.length <= 1 && pct(score) < 65) {
    lines.push("Nenhum candidato suficientemente parecido com o nome da planilha.");
  }
  return lines.join("\n") || "Sem detalhes registrados.";
}
