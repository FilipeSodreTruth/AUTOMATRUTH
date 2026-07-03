export type Tone = "ok" | "warn" | "info" | "danger" | "muted";

// Faixa do score -> tom. Defaults alinhados a Setting.highScoreMin/mediumScoreMin.
export function scoreTone(value: number, highMin = 85, mediumMin = 65): "ok" | "warn" | "danger" {
  if (value >= highMin) return "ok";
  if (value >= mediumMin) return "warn";
  return "danger";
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
