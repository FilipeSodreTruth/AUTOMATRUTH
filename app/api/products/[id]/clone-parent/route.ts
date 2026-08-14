import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Liga/desliga "Clonar dados do pai" (export Bling) de um produto pai com variacoes.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const product = await prisma.productReview.findUnique({ where: { id }, select: { id: true, projectId: true } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const cloneParentData = Boolean(body?.cloneParentData);
  await prisma.productReview.update({ where: { id }, data: { cloneParentData } });
  return NextResponse.json({ ok: true, cloneParentData });
}
