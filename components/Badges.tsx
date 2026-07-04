import { confidenceLabel, productStatusLabel } from "@/lib/utils";
import { Chip } from "@/components/hud";
import { confidenceTone, productStatusTone } from "@/lib/hud";

// Migrado de classes pastel fixas (bg-emerald-100/text-emerald-800 etc.) para o
// Chip do design system: cor derivada do token via color-mix, acompanha o tema.
export function ConfidenceBadge({ level, title }: { level?: string | null; title?: string }) {
  return (
    <Chip tone={confidenceTone(level)}>
      <span className={title ? "cursor-help" : undefined} title={title}>{confidenceLabel(level)}</span>
    </Chip>
  );
}

export function ScoreBadge({ score, title }: { score?: number | null; title?: string }) {
  const value = scorePercent(score);
  return (
    <Chip tone="muted">
      <span className={title ? "cursor-help" : undefined} title={title}>
        Score {score === null || score === undefined ? "-" : `${value}%`}
      </span>
    </Chip>
  );
}

export function scorePercent(score?: number | null) {
  if (score === null || score === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

// Cores por etapa do fluxo: ambar = aguardando acao, azul = fonte definida,
// violeta = texto gerado aguardando aprovacao, verde = finalizado, vermelho = problema.
// productStatusTone (lib/hud.ts) mapeia cada status para o tom discreto do Chip.
export function StatusBadge({ status }: { status: string }) {
  return <Chip tone={productStatusTone(status)}>{productStatusLabel(status)}</Chip>;
}
