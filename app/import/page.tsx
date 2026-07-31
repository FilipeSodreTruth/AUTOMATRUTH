import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SpreadsheetImportForm } from "@/components/SpreadsheetImportForm";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { Kicker } from "@/components/hud";
import { getUsageForUser } from "@/lib/client-account-db";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export default async function ImportPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const usage = await getUsageForUser(user); // null p/ operador/admin: nada muda na pagina

  return (
    <AppShell role={user.role}>
      {usage && <PlanBanner usage={usage} />}

      <div className="mb-6">
        <Kicker>IMPORTAR</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Importar planilha</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Importando para o projeto{" "}
          <a className="font-semibold hover:underline" style={{ color: "var(--ink)" }} href="/projects">{project.name}</a>. Cole os dados da planilha para buscar candidatos no Mercado Livre e criar a fila de revisão.
        </p>
      </div>
      <SpreadsheetImportForm projectId={project.id} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
