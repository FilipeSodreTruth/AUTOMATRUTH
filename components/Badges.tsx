import { cn, confidenceLabel, productStatusLabel } from "@/lib/utils";

export function ConfidenceBadge({ level, title }: { level?: string | null; title?: string }) {
  const normalized = level === "alta" ? "alta" : level === "media" ? "media" : level === "baixa" ? "baixa" : "indefinida";
  return (
    <span
      title={title}
      className={cn(
        title && "cursor-help",
        "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
        normalized === "alta" && "bg-emerald-100 text-emerald-800",
        normalized === "media" && "bg-amber-100 text-amber-800",
        normalized === "baixa" && "bg-red-100 text-red-800",
        normalized === "indefinida" && "bg-slate-100 text-slate-700"
      )}
    >
      {confidenceLabel(level)}
    </span>
  );
}

export function ScoreBadge({ score, title }: { score?: number | null; title?: string }) {
  const value = scorePercent(score);
  return (
    <span
      title={title}
      className={cn(
        title && "cursor-help",
        "inline-flex rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-500"
      )}
    >
      Score {score === null || score === undefined ? "-" : `${value}%`}
    </span>
  );
}

export function scorePercent(score?: number | null) {
  if (score === null || score === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

// Cores por etapa do fluxo: ambar = aguardando acao, azul = fonte definida,
// violeta = texto gerado aguardando aprovacao, verde = finalizado, vermelho = problema.
export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
        ["pending_review", "reviewing", "ai_pending"].includes(status) && "bg-amber-100 text-amber-900",
        ["confirmed", "visual_reference", "partial_reference", "manual_source"].includes(status) && "bg-blue-100 text-blue-800",
        ["ignored_ml", "variation_no_ml"].includes(status) && "bg-slate-100 text-slate-600",
        status === "ai_generated" && "bg-violet-100 text-violet-800",
        ["ai_approved", "ready_to_export", "exported"].includes(status) && "bg-emerald-100 text-emerald-800",
        ["ai_rejected", "export_error"].includes(status) && "bg-red-100 text-red-800",
        status === "prohibited" && "bg-red-600 text-white",
        !["pending_review", "reviewing", "ai_pending", "confirmed", "visual_reference", "partial_reference", "manual_source", "ignored_ml", "variation_no_ml", "ai_generated", "ai_approved", "ready_to_export", "exported", "ai_rejected", "export_error"].includes(status) && "bg-slate-100 text-slate-700"
      )}
    >
      {productStatusLabel(status)}
    </span>
  );
}
