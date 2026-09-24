import { Project } from "@prisma/client";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SessionUser, isAdmin, isCliente } from "@/lib/session";

export const PROJECT_COOKIE = "automatruth_project";

// Acesso a projeto: admin ve tudo; dono ve o seu; usuarios CLIENTE da mesma
// conta compartilham os projetos entre si (a conta e a empresa). Async porque
// o caso cliente consulta a conta do dono. NAO exporte versao sync - call site
// esquecido tem que quebrar a compilacao, nao passar em silencio.
export async function ensureProjectAccess(
  user: SessionUser,
  project: Pick<Project, "id" | "ownerId">
): Promise<boolean> {
  if (isAdmin(user) || project.ownerId === user.id) return true;
  if (user.role === "cliente" && user.clientAccountId) {
    const owner = await prisma.user.findUnique({
      where: { id: project.ownerId },
      select: { clientAccountId: true }
    });
    return owner?.clientAccountId === user.clientAccountId;
  }
  const collaboration = await prisma.projectCollaborator.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: user.id } }
  });
  return Boolean(collaboration);
}

// Quem pode adicionar/remover colaborador de um projeto - so dono ou admin,
// nunca um colaborador comum (colaborador tem acesso igual ao dono pra USAR
// o projeto, mas nao pra gerenciar quem mais entra).
export function canManageCollaborators(user: SessionUser, project: Pick<Project, "ownerId">): boolean {
  return isAdmin(user) || (!isCliente(user) && project.ownerId === user.id);
}

// Projeto selecionado (cookie), validando que o usuario pode acessa-lo.
export async function getCurrentProject(user: SessionUser): Promise<Project | null> {
  const store = await cookies();
  const projectId = store.get(PROJECT_COOKIE)?.value || "";
  if (!projectId) return null;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || project.archivedAt || project.deletedAt) return null;
  if (!(await ensureProjectAccess(user, project))) return null;
  return project;
}

// Resolve um projeto: por id explicito (com checagem de acesso) OU o projeto
// atual (cookie). Usado pelas rotas que podem agir num projeto especifico
// (ex.: configurar o Bling de um card na tela de Projetos).
export async function resolveAccessibleProject(user: SessionUser, requestedId?: string | null): Promise<Project | null> {
  if (requestedId) {
    const project = await prisma.project.findUnique({ where: { id: requestedId } });
    if (!project || !(await ensureProjectAccess(user, project))) return null;
    return project;
  }
  return getCurrentProject(user);
}

// Produtos antigos (sem projeto) sao adotados pelo projeto "Geral" do admin.
// Roda de forma preguicosa quando um admin abre a tela de projetos.
export async function adoptLegacyProducts(user: SessionUser) {
  if (!isAdmin(user)) return;
  const orphans = await prisma.productReview.count({ where: { projectId: null } });
  if (!orphans) return;
  let general = await prisma.project.findFirst({ where: { name: "Geral", ownerId: user.id } });
  if (!general) {
    general = await prisma.project.create({
      data: { name: "Geral", description: "Produtos importados antes dos projetos", ownerId: user.id, requiredPhotoCount: 4 }
    });
  }
  await prisma.productReview.updateMany({ where: { projectId: null }, data: { projectId: general.id } });
}
