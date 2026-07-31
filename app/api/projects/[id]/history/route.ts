import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const [imports, exports] = await Promise.all([
    prisma.importBatch.findMany({
      where: { projectId: id },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 100
    }),
    prisma.exportRecord.findMany({
      where: { projectId: id },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 100
    })
  ]);

  return NextResponse.json({ ok: true, imports, exports });
}
