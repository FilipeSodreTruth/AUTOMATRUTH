import { NextResponse } from "next/server";
import { canManageCollaborators } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Remove um colaborador. Idempotente (deleteMany nunca erra por 0 linhas).
export async function DELETE(request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  await prisma.projectCollaborator.deleteMany({ where: { projectId: id, userId } });

  return NextResponse.json({ ok: true });
}
