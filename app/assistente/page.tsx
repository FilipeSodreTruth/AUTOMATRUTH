import { redirect } from "next/navigation";
import Link from "next/link";
import { AppShell, NavReopenButton } from "@/components/AppShell";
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
  if (!project) return (
    <AppShell role={user.role}>
      <div className="mx-auto max-w-xl py-12">
        <div className="mb-4 flex items-center gap-3">
          <NavReopenButton />
          <h1 className="text-xl font-medium">Assistente do projeto</h1>
        </div>
        <p className="mb-6 text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
          Abra um projeto para usar o assistente. Na tela de Projetos, clique em Abrir no projeto desejado e depois volte ao assistente pelo menu.
        </p>
        <Link href="/projects" className="focus-ring inline-flex rounded-full border px-5 py-2.5 text-sm" style={{ borderColor: "var(--line)", color: "var(--accent)" }}>
          Escolher projeto
        </Link>
      </div>
    </AppShell>
  );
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
