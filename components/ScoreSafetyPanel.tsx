import { ProductReview, MercadoLivreCandidate } from "@prisma/client";
import { scorePercent } from "@/components/Badges";
import { Chip, Panel, Score } from "@/components/hud";
import { confidenceTone } from "@/lib/hud";
import { fromJsonString } from "@/lib/json";
import { confidenceLabel } from "@/lib/utils";

export function ScoreSafetyPanel({ product, candidate }: { product: ProductReview; candidate?: MercadoLivreCandidate | null }) {
  const source = candidate?.sourceType ?? "Nenhuma fonte confirmada";
  const scoreValue = candidate?.score ?? product.scoreChosen;
  const level = candidate?.confidenceLevel ?? product.confidenceLevel;
  const recommendation = recommendationFor(product.confidenceLevel, product.scoreChosen);
  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Score e seguranca</h2>
        <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
          Score {scoreValue === null || scoreValue === undefined ? "-" : <Score value={scorePercent(scoreValue)} />}{scoreValue === null || scoreValue === undefined ? "" : "%"}
        </span>
        <Chip tone={confidenceTone(level)}>{confidenceLabel(level)}</Chip>
      </div>
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <Info title="Fonte escolhida" value={source} />
        <Info title="Correspondencias" value={formatList(fromJsonString(candidate?.matches, []))} />
        <Info title="Conflitos" value={formatList(fromJsonString(candidate?.conflicts, []))} />
        <Info title="Avisos" value={formatList(fromJsonString(candidate?.warnings, []))} />
      </div>
      <div className="mt-4 rounded-card border p-3 text-sm font-medium" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)", color: "var(--ink)" }}>
        {recommendation}
      </div>
    </Panel>
  );
}

function Info({ title, value }: { title: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>{title}</p>
      <p className="mt-1" style={{ color: "var(--ink)" }}>{value}</p>
    </div>
  );
}

function formatList(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.map((item) => typeof item === "string" ? item : JSON.stringify(item)).join(", ") : "Nenhum";
  if (value && typeof value === "object") return JSON.stringify(value);
  return value ? String(value) : "Nenhum";
}

function recommendationFor(level?: string | null, score?: number | null) {
  if (level === "alta" || (score ?? 0) >= 85) return "Produto com confiança alta. Pode usar atributos técnicos do Mercado Livre após aprovação humana.";
  if (level === "media" || (score ?? 0) >= 65) return "Produto com confiança média. Use preferencialmente como apoio contextual ou parcial.";
  return "Produto sem prova forte de identidade. Não usar atributos técnicos do Mercado Livre sem revisão detalhada.";
}
