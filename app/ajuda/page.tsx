import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { Kicker } from "@/components/hud";
import { HELP_SECTIONS } from "@/lib/help-content";
import { getSessionUser } from "@/lib/session";

// Resumo visual das 5 etapas (Task 11 pode trocar por StageTrack depois).
const ETAPAS = ["Importar", "Revisar", "Textos", "Fotos", "Exportar"];

export default async function AjudaPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>AJUDA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Como funciona</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Um guia simples de cada etapa, do começo ao fim. Clique numa seção para abrir.
        </p>
      </div>

      <ol className="mb-8 flex flex-wrap items-center gap-2">
        {ETAPAS.map((etapa, i) => (
          <li key={etapa} className="flex items-center gap-2">
            <div
              className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium"
              style={{ borderColor: "var(--line)", color: "var(--ink)" }}
            >
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
              >
                {i + 1}
              </span>
              {etapa}
            </div>
            {i < ETAPAS.length - 1 && <ChevronRight size={14} style={{ color: "var(--muted)" }} aria-hidden />}
          </li>
        ))}
      </ol>

      <div className="space-y-3">
        {HELP_SECTIONS.map((s, i) => (
          <div key={s.id} id={s.id} className="scroll-mt-6">
            <CollapsibleSection title={s.title} step={i + 1} defaultOpen={false} hashId={s.id}>
              <p className="text-sm" style={{ color: "var(--ink)" }}>{s.intro}</p>
              {s.steps && (
                <ol className="list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--ink)" }}>
                  {s.steps.map((st) => (
                    <li key={st}>{st}</li>
                  ))}
                </ol>
              )}
              {s.note && <p className="text-xs" style={{ color: "var(--muted)" }}>{s.note}</p>}
            </CollapsibleSection>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
