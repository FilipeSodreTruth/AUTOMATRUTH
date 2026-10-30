import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
export type AssistantContext = { projectId: string; userId: string };
export class AssistantAccessError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function requireAssistantAccess(requestedProjectId?: string) {
  const user = await getSessionUser();
  if (!user) throw new AssistantAccessError(401, "Sessão necessária.");
  if (user.role !== "admin" && user.role !== "operador")
    throw new AssistantAccessError(
      403,
      "Assistente disponível apenas para equipe interna.",
    );
  const project = await getCurrentProject(user);
  if (
    !project ||
    project.archivedAt ||
    project.deletedAt ||
    (requestedProjectId && project.id !== requestedProjectId)
  )
    throw new AssistantAccessError(403, "Projeto ativo indisponível.");
  if (project.erp !== "bling")
    throw new AssistantAccessError(
      403,
      "Assistente disponível para projetos Bling.",
    );
  return {
    user,
    project,
    context: {
      projectId: project.id,
      userId: user.id,
    } satisfies AssistantContext,
  };
}
