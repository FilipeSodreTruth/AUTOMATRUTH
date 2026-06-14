import { ProductReview, MercadoLivreCandidate } from "@prisma/client";
import { ConfidenceBadge, ScoreBadge } from "@/components/Badges";
import { Card } from "@/components/ui";
import { fromJsonString } from "@/lib/json";

export function ScoreSafetyPanel({ product, candidate }: { product: ProductReview; candidate?: MercadoLivreCandidate | null }) {
  const source = candidate?.sourceType ?? "Nenhuma fonte confirmada";
  const recommendation = recommendationFor(product.confidenceLevel, product.scoreChosen);
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">Score e seguranca</h2>
        <ScoreBadge score={candidate?.score ?? product.scoreChosen} />
        <ConfidenceBadge level={candidate?.confidenceLevel ?? product.confidenceLevel} />
      </div>
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <Info title="Fonte escolhida" value={source} />
        <Info title="Correspondencias" value={formatList(fromJsonString(candidate?.matches, []))} />
        <Info title="Conflitos" value={formatList(fromJsonString(candidate?.conflicts, []))} />
        <Info title="Avisos" value={formatList(fromJsonString(candidate?.warnings, []))} />
      </div>
      <div className="mt-4 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm font-medium text-slate-800 dark:text-slate-200">{recommendation}</div>
    </Card>
  );
}

function Info({ title, value }: { title: string; value: string }) {
  return <div><p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{title}</p><p className="mt-1 text-slate-800 dark:text-slate-200">{value}</p></div>;
}

function formatList(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.map((item) => typeof item === "string" ? item : JSON.stringify(item)).join(", ") : "Nenhum";
  if (value && typeof value === "object") return JSON.stringify(value);
  return value ? String(value) : "Nenhum";
}

function recommendationFor(level?: string | null, score?: number | null) {
  if (level === "alta" || (score ?? 0) >= 85) return "Produto com confianca alta. Pode usar atributos tecnicos do Mercado Livre apos aprovacao humana.";
  if (level === "media" || (score ?? 0) >= 65) return "Produto com confianca media. Use preferencialmente como apoio contextual ou parcial.";
  return "Produto sem prova forte de identidade. Nao usar atributos tecnicos do Mercado Livre sem revisao detalhada.";
}
