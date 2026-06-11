import { cn, confidenceLabel, productStatusLabel } from "@/lib/utils";

export function ConfidenceBadge({ level }: { level?: string | null }) {
  const normalized = level === "alta" ? "alta" : level === "media" ? "media" : level === "baixa" ? "baixa" : "indefinida";
  return (
    <span
      className={cn(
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

export function ScoreBadge({ score }: { score?: number | null }) {
  const value = scorePercent(score);
  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", value >= 85 && "bg-emerald-100 text-emerald-800", value >= 65 && value < 85 && "bg-amber-100 text-amber-800", value < 65 && "bg-red-100 text-red-800")}>
      Score {score === null || score === undefined ? "-" : `${value}%`}
    </span>
  );
}

export function scorePercent(score?: number | null) {
  if (score === null || score === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold",
        ["pending_review", "reviewing", "ai_pending"].includes(status) && "bg-blue-50 text-blue-800",
        ["confirmed", "visual_reference", "partial_reference", "manual_source"].includes(status) && "bg-indigo-50 text-indigo-800",
        ["ignored_ml", "variation_no_ml"].includes(status) && "bg-slate-100 text-slate-700",
        status === "ai_generated" && "bg-amber-100 text-amber-800",
        ["ai_approved", "ready_to_export", "exported"].includes(status) && "bg-emerald-100 text-emerald-800",
        ["ai_rejected", "export_error"].includes(status) && "bg-red-100 text-red-800",
        !["pending_review", "reviewing", "ai_pending", "confirmed", "visual_reference", "partial_reference", "manual_source", "ignored_ml", "variation_no_ml", "ai_generated", "ai_approved", "ready_to_export", "exported", "ai_rejected", "export_error"].includes(status) && "bg-slate-100 text-slate-700"
      )}
    >
      {productStatusLabel(status)}
    </span>
  );
}
