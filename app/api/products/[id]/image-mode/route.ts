import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Liga/desliga o modo "Ja tenho minhas fotos" (pular IA) do produto. Quando
// ligado, o robo nao gera imagens para ele mesmo antes de subir as fotos.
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
  const useOwnImages = Boolean(body?.useOwnImages);
  await prisma.productReview.update({ where: { id }, data: { useOwnImages } });
  return NextResponse.json({ ok: true, useOwnImages });
}
