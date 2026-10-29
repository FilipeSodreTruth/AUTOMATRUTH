import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProjectAssistant } from "@/components/assistant/ProjectAssistant";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { getBlingConnectionStatus } from "@/lib/bling-client";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "admin" && user.role !== "operador") redirect("/projects");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");
  if (project.erp !== "bling")
    return (
      <AppShell role={user.role}>
        <h1 className="font-serif text-3xl">Assistente do projeto</h1>
        <p className="mt-4">
          A consulta ao ERP nesta versão está disponível para projetos Bling.
        </p>
      </AppShell>
    );
  const connection = await getBlingConnectionStatus(project.id);
  return (
    <AppShell role={user.role}>
      <h1 className="mb-2 font-serif text-3xl" style={{ color: "var(--ink)" }}>
        Assistente do projeto
      </h1>
      <p className="mb-6 text-sm" style={{ color: "var(--muted)" }}>
        Consultas e conferências para a equipe.
      </p>
      <ProjectAssistant
        key={project.id}
        projectId={project.id}
        projectName={project.name}
        accountName={connection.accountName}
        connected={connection.connected}
      />
    </AppShell>
  );
}
