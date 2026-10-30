import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProjectAssistant } from "@/components/assistant/ProjectAssistant";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { getReadonlyBlingStatus } from "@/lib/assistant/bling-readonly/auth";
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
  const [connection, officialBlingStatus] = await Promise.all([
    getBlingConnectionStatus(project.id),
    getReadonlyBlingStatus({ projectId: project.id, userId: user.id }),
  ]);
  return (
    <AppShell role={user.role}>
      <ProjectAssistant
        key={project.id}
        projectId={project.id}
        projectName={project.name}
        accountName={officialBlingStatus.configured ? (officialBlingStatus.connected && !officialBlingStatus.needsReconnect ? "Aplicativo próprio de consulta" : null) : connection.accountName}
        connected={officialBlingStatus.configured ? officialBlingStatus.connected && !officialBlingStatus.needsReconnect : connection.connected}
        officialBlingStatus={officialBlingStatus}
        modelName={
          (
            process.env.ASSISTANT_AI_MODEL ||
            process.env.AI_MODEL ||
            ""
          ).includes("gpt-6-luna")
            ? "GPT-6 Luna"
            : (process.env.ASSISTANT_AI_MODEL || process.env.AI_MODEL || "").includes("deepseek-v4.1-flash")
            ? "DeepSeek V4.1 Flash"
            : "IA do projeto"
        }
      />
    </AppShell>
  );
}
