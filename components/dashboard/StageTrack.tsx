import { Check } from "lucide-react";
import type { WorkflowStageResult } from "@/lib/workflow-stage";

// Trilha (1)→(5) do fluxo. done = check verde; current = numero em neon; todo = cinza.
export function StageTrack({ steps }: { steps: WorkflowStageResult["steps"] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-3">
      {steps.map((s, i) => (
        <li key={s.id} className="flex items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            style={
              s.state === "current"
          ? { background: "var(--neon)", color: "var(--accent-ink)", boxShadow: "var(--glow)" }
                : s.state === "done"
                  ? { background: "color-mix(in srgb, var(--ok) 18%, transparent)", color: "var(--ok)" }
                  : { background: "color-mix(in srgb, var(--line) 70%, transparent)", color: "var(--muted)" }
            }
          >
            {s.state === "done" ? <Check size={13} /> : i + 1}
          </span>
          <span
            className="text-sm font-medium"
            style={{ color: s.state === "current" ? "var(--ink)" : "var(--muted)", fontWeight: s.state === "current" ? 700 : 500 }}
          >
            {s.label}
          </span>
          {i < steps.length - 1 && <span aria-hidden className="mx-1 hidden h-px w-6 sm:block" style={{ background: "var(--line)" }} />}
        </li>
      ))}
    </ol>
  );
}
