import { compararComNome, type MotivoExclusao } from "./opportunities/scan-comparability";
import { FABRICS, KIT, audience, hasAny, tokenize } from "./opportunities/comparables";
import type { Offer } from "./sales-meeting";

const reasons: Record<MotivoExclusao, string> = {
  kit_vs_unidade: "Kit",
  unidade_vs_kit: "Possível unidade avulsa",
  familia_diferente: "Outro tipo de peça",
  publico_diferente: "Outro público",
  grade_diferente: "Outra grade",
  tecido_diferente: "Outro tecido",
  usado: "Usado"
};
const skip = new Set([
  "a",
  "o",
  "as",
  "os",
  "de",
  "da",
  "das",
  "do",
  "dos",
  "para",
  "e",
  "com",
  "em",
  "por",
  "un",
  "unidades",
  "pecas"
]);
function profile(name: string) {
  // "Baby look" é um modelo, e os números soltos da grade não são quantidades.
  const title = tokenize(name)
    .text.replace(/\bbaby look\b/g, "babylook")
    .replace(/\bcotton\b/g, "algodao")
    .replace(/\bconjuntos?\b/g, "kit")
    .replace(/\bviscolaycra\b/g, "viscolycra")
    .replace(/\b(\d+) (ml|kg|g|l|cm|mm|gb|tb|v|w)\b/g, "$1$2");
  const parsed = tokenize(title);
  const { tokens, set } = parsed;
  const qty =
    title.match(/\b(?:kit|combo|pack|kt|lote|conjunto)\s*(?:(?:com|de) )?(\d{1,3})\b/)?.[1] ??
    title.match(
      /\b(\d{1,3})\s*(?:unidades|pares|un|pecas|pcs|pçs|camisetas|blusas|camisas|vestidos|frascos|garrafas|canecas)\b/
    )?.[1];
  const kit = hasAny(set, KIT) || Number(qty) > 1;
  const terms = new Set(tokens.filter((t) => !skip.has(t) && !KIT.has(t) && !/^\d+$/.test(t)));
  const measures = tokens.filter((t) => /^\d+(ml|kg|g|l|cm|mm|gb|tb|v|w)$/.test(t));
  return { title, qty, kit, terms, measures, age: audience(parsed).age, fabric: hasAny(set, FABRICS) };
}

function difference(base: ReturnType<typeof profile>, ad: ReturnType<typeof profile>) {
  if (base.kit !== ad.kit) return ad.kit ? "Kit" : "Possível unidade avulsa";
  if (base.qty && ad.qty && base.qty !== ad.qty) return "Quantidade diferente";
  if (
    base.measures.some((m) =>
      ad.measures.some((other) => other.replace(/^\d+/, "") === m.replace(/^\d+/, "") && other !== m)
    )
  )
    return "Medida diferente";
  const { motivo } = compararComNome(base.title, ad.title);
  if (motivo) return reasons[motivo];
  if (base.age !== "unknown" && ad.age === "unknown") return "Faixa etária a conferir";
  if (base.fabric && !ad.fabric) return "Tecido a conferir";
  return "";
}

export function rankOffers(name: string, cards: Offer[]) {
  const base = profile(name);
  return cards
    .map((card) => {
      const ad = profile(card.title);
      const reason = difference(base, ad);
      const common = [...base.terms].filter((t) => ad.terms.has(t)).length;
      const score = common / Math.max(1, base.terms.size);
      const similar =
        !reason &&
        score >= 0.6 &&
        (common >= 2 || base.terms.size === 1) &&
        (!base.kit || (!!base.qty && base.qty === ad.qty)) &&
        base.measures.every((m) => ad.terms.has(m));
      const label = reason || (similar ? "Título semelhante" : "Conferir modelo");
      return { card, similar, kit: ad.kit, label, reason, score, common };
    })
    .sort(
      (a, b) =>
        Number(b.similar) - Number(a.similar) ||
        Number(!!a.reason) - Number(!!b.reason) ||
        Number(a.kit !== base.kit) - Number(b.kit !== base.kit) ||
        b.score - a.score
    );
}
