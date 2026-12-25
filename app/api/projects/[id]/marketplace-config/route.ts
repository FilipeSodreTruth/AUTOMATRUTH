import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id },
    select: { id: true, ownerId: true }
  });
  if (!project) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  if (!(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
  }

  const configs = await prisma.projectMarketplaceConfig.findMany({
    where: { projectId: id },
    orderBy: { marketplace: "asc" }
  });
  return NextResponse.json({ ok: true, configs });
}
