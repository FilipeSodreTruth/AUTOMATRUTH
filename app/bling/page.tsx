import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";
import { BlingImportButton } from "@/components/BlingImportButton";
import { YoutubeEmbed } from "@/components/YoutubeEmbed";
import { HelpLink } from "@/components/HelpLink";
import { Kicker } from "@/components/hud";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export default async function BlingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  return (
    <AppShell role={user.role}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Bling</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Conecte a conta Bling deste projeto para enviar os produtos prontos.
          </p>
        </div>
        <HelpLink section="bling" />
      </div>
      <div className="max-w-2xl space-y-4">
        <BlingProjectPanel showOwnApp />
        <BlingImportButton />
        <YoutubeEmbed videoId="URyV-bGO_WA" title="Vídeo tutorial: Bling" />
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
