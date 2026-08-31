import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { OlistProjectPanel } from "@/components/OlistProjectPanel";
import { HelpLink } from "@/components/HelpLink";
import { Kicker } from "@/components/hud";
import { canManageErpConnection } from "@/lib/erp-connection-access";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export default async function OlistPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  return (
    <AppShell role={user.role}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Olist</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Conecte o Olist ERP (Tiny) deste projeto para enviar os produtos prontos.
          </p>
        </div>
        <HelpLink section="olist" />
      </div>
      <div className="max-w-2xl">
        <OlistProjectPanel
          showCredentials={canManageErpConnection({
            role: user.role,
            isProjectOwner: project.ownerId === user.id
          })}
        />
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
