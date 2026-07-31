import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Define a tag/grupo de tags do projeto usada na exportacao pro Bling.
// body { tag } - vazio limpa (volta ao padrao "Truth Commerce").
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id }, select: { id: true, ownerId: true } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const tag = String(body?.tag ?? "").trim().slice(0, 80);
  await prisma.project.update({ where: { id }, data: { blingTag: tag || null } });
  return NextResponse.json({ ok: true, blingTag: tag || null });
}
