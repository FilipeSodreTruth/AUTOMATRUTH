export type Tone = "ok" | "warn" | "info" | "danger" | "muted";

// Faixa do score -> tom. Defaults alinhados a Setting.highScoreMin/mediumScoreMin.
export function scoreTone(value: number, highMin = 85, mediumMin = 65): "ok" | "warn" | "danger" {
  if (value >= highMin) return "ok";
  if (value >= mediumMin) return "warn";
  return "danger";
}

// Status do fluxo de produto (StatusBadge/Badges.tsx) -> tom discreto do Chip.
// Mesma classificacao de cores da StatusBadge, so que mapeada para ok/warn/info/danger/muted.
export function productStatusTone(status: string): Tone {
  if (["pending_review", "reviewing", "ai_pending", "ai_generated"].includes(status)) return "warn";
  if (["confirmed", "visual_reference", "partial_reference", "manual_source"].includes(status)) return "info";
  if (["ignored_ml", "variation_no_ml"].includes(status)) return "muted";
  if (["ai_approved", "ready_to_export", "exported"].includes(status)) return "ok";
  if (["ai_rejected", "export_error", "prohibited"].includes(status)) return "danger";
  return "muted";
}

// Nivel de confianca (ConfidenceBadge/Badges.tsx) -> tom discreto do Chip.
export function confidenceTone(level?: string | null): Tone {
  if (level === "alta" || level === "high") return "ok";
  if (level === "media" || level === "medium") return "warn";
  if (level === "baixa" || level === "low") return "danger";
  return "muted";
}

// Pontos "x,y x,y ..." p/ <polyline> SVG. Maior valor no topo (y menor). Vazio -> "".
export function sparklinePoints(values: number[], w = 100, h = 20): string {
  if (!values.length) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const stepX = values.length > 1 ? w / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = Math.round(i * stepX);
      const y = span === 0 ? h / 2 : Math.round(h - ((v - min) / span) * h);
      return `${x},${y}`;
    })
    .join(" ");
}
