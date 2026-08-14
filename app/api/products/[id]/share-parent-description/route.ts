import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Liga/desliga "herdar descricao do pai" nas variacoes (export Bling) de um produto
// pai. Ligado: as variacoes usam a descricao do pai e nao geram copy propria (so foto).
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
  const shareParentDescription = Boolean(body?.shareParentDescription);
  await prisma.productReview.update({ where: { id }, data: { shareParentDescription } });
  return NextResponse.json({ ok: true, shareParentDescription });
}
