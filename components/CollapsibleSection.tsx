"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Panel } from "@/components/hud";
import { cn } from "@/lib/utils";

export type SectionStatus = { text: string; tone: "ok" | "warn" | "muted" };

const TONE_VAR: Record<SectionStatus["tone"], string> = { ok: "var(--ok)", warn: "var(--warn)", muted: "var(--muted)" };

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
  hashId,
  children
}: {
  title: string;
  step?: number;
  status?: SectionStatus;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  // Ancora de URL: quando location.hash === `#${hashId}`, a secao abre sozinha
  // (o "?" contextual aponta para ca — ajuda que aterrissa fechada nao ajuda).
  hashId?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = `sec-${title.replace(/\s+/g, "-").toLowerCase()}`;

  useEffect(() => {
    if (!hashId) return;
    const abrirPeloHash = () => {
      if (window.location.hash === `#${hashId}`) setOpen(true);
    };
    abrirPeloHash();
    window.addEventListener("hashchange", abrirPeloHash);
    return () => window.removeEventListener("hashchange", abrirPeloHash);
  }, [hashId]);

  return (
    <Panel variant="flat" className="p-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-5 py-4 text-left"
      >
        {step != null && (
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
          style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
          >
            {step}
          </span>
        )}
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>{title}</h2>
        {status && (
          <span
            className="ml-2 rounded-full px-2 py-0.5 text-xs font-semibold"
            style={{ color: TONE_VAR[status.tone], background: `color-mix(in srgb, ${TONE_VAR[status.tone]} 14%, transparent)` }}
          >
            {status.text}
          </span>
        )}
        <ChevronDown size={18} className={cn("ml-auto transition-transform", open && "rotate-180")} style={{ color: "var(--muted)" }} />
      </button>

      {summary && <div className="border-t px-5 py-3" style={{ borderColor: "var(--line)" }}>{summary}</div>}

      {/* Corpo sempre montado; so a classe `hidden` muda -> preserva poll e texto nao salvo. */}
      <div id={bodyId} className={cn("space-y-4 border-t px-5 py-4", !open && "hidden")} style={{ borderColor: "var(--line)" }}>
        {children}
      </div>
    </Panel>
  );
}
