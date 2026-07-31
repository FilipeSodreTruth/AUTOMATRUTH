import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { Kicker } from "@/components/hud";
import { getSessionUser } from "@/lib/session";
import { APP_SETUP_GUIDES } from "@/lib/app-setup-guide";
import { blingRedirectUri } from "@/lib/bling-client";
import { olistRedirectUri } from "@/lib/olist-client";

export default async function CriarAppsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const redirectByGuide: Record<string, string> = {
    bling: blingRedirectUri(),
    olist: olistRedirectUri(),
  };

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>INTEGRACOES</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>
          Como criar os apps (Bling e Olist)
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Passo a passo para criar o aplicativo OAuth do cliente em cada ERP. Depois de criar,
          você cola o Client ID e o Client Secret na tela do ERP dentro do projeto.
        </p>
      </div>

      <div className="space-y-3">
        {APP_SETUP_GUIDES.map((g, i) => (
          <div key={g.id} id={g.id} className="scroll-mt-6">
            <CollapsibleSection title={g.title} step={i + 1} defaultOpen={i === 0}>
              <p className="text-sm" style={{ color: "var(--ink)" }}>{g.intro}</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--ink)" }}>
                {g.steps.map((st) => (
                  <li key={st}>{st}</li>
                ))}
              </ol>
              <div
                className="rounded-card border px-4 py-3"
                style={{ borderColor: "var(--neon)", background: "color-mix(in srgb, var(--neon) 8%, transparent)" }}
              >
                <p className="mb-1 text-xs font-semibold" style={{ color: "var(--ink)" }}>
                  {g.redirectLabel}
                </p>
                <code className="block break-all font-mono text-sm" style={{ color: "var(--ink)" }}>
                  {redirectByGuide[g.id]}
                </code>
              </div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>{g.note}</p>
            </CollapsibleSection>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
