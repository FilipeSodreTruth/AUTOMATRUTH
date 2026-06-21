import { Project } from "@prisma/client";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SessionUser, isAdmin } from "@/lib/session";

export const PROJECT_COOKIE = "automatruth_project";

export function canAccessProject(user: SessionUser, project: Pick<Project, "ownerId">) {
  return isAdmin(user) || project.ownerId === user.id;
}

// Projeto selecionado (cookie), validando que o usuario pode acessa-lo.
export async function getCurrentProject(user: SessionUser): Promise<Project | null> {
  const store = await cookies();
  const projectId = store.get(PROJECT_COOKIE)?.value || "";
  if (!projectId) return null;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || project.archivedAt || project.deletedAt || !canAccessProject(user, project)) return null;
  return project;
}

// Resolve um projeto: por id explicito (com checagem de acesso) OU o projeto
// atual (cookie). Usado pelas rotas que podem agir num projeto especifico
// (ex.: configurar o Bling de um card na tela de Projetos).
export async function resolveAccessibleProject(user: SessionUser, requestedId?: string | null): Promise<Project | null> {
  if (requestedId) {
    const project = await prisma.project.findUnique({ where: { id: requestedId } });
    if (!project || !canAccessProject(user, project)) return null;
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
      data: { name: "Geral", description: "Produtos importados antes dos projetos", ownerId: user.id }
    });
  }
  await prisma.productReview.updateMany({ where: { projectId: null }, data: { projectId: general.id } });
}
