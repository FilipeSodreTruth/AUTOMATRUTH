"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@/components/ui";
import { cn } from "@/lib/utils";

export type SectionStatus = { text: string; tone: "ok" | "warn" | "muted" };

// Secao recolhivel reutilizavel (cabecalho clicavel + corpo). IMPORTANTE: o corpo
// fica SEMPRE montado e e escondido via CSS (`hidden`), nao desmontado - assim
// paineis com poll (galeria de imagens) ou texto nao salvo nao perdem estado ao
// recolher. (Difere de propostito do BlingProjectPanel, que desmonta.)
export function CollapsibleSection({
  title,
  step,
  status,
  summary,
  defaultOpen = false,
  children
}: {
  title: string;
  step?: number;
  status?: SectionStatus;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = `sec-${title.replace(/\s+/g, "-").toLowerCase()}`;

  return (
    <Card className="p-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-5 py-4 text-left"
      >
        {step != null && (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
            {step}
          </span>
        )}
        <h2 className="text-base font-semibold">{title}</h2>
        {status && (
          <span
            className={cn(
              "ml-2 rounded-full px-2 py-0.5 text-xs font-semibold",
              status.tone === "ok" && "bg-emerald-50 text-emerald-700",
              status.tone === "warn" && "bg-amber-50 text-amber-700",
              status.tone === "muted" && "bg-slate-100 text-slate-600"
            )}
          >
            {status.text}
          </span>
        )}
        <ChevronDown size={18} className={cn("ml-auto text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {summary && <div className="border-t border-slate-100 px-5 py-3">{summary}</div>}

      {/* Corpo sempre montado; so a classe `hidden` muda -> preserva poll e texto nao salvo. */}
      <div id={bodyId} className={cn("space-y-4 border-t border-slate-100 px-5 py-4", !open && "hidden")}>
        {children}
      </div>
    </Card>
  );
}
