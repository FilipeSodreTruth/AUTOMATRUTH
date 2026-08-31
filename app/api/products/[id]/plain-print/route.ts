import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Liga/desliga o modo "sem estampa" do produto: a peca tem estampa de marca
// licenciada (Minnie, Snoopy, Simpsons) e a IA recusa gerar. Com o modo ligado a
// IA desenha a MESMA peca com a area da estampa lisa - o operador compoe a arte
// real por cima. O worker/robo tambem ligam sozinhos no primeiro bloqueio; esta
// rota e pro operador antecipar (ou desfazer).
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

  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const plainPrintMode = Boolean(body?.plainPrintMode);
  // Ligar limpa o bloqueio anterior: o motivo dele era justamente a estampa, e
  // sem isso o produto ficaria pausado com um erro que ja nao vale mais.
  await prisma.productReview.update({
    where: { id },
    data: { plainPrintMode, ...(plainPrintMode ? { imageGenError: null } : {}) }
  });
  return NextResponse.json({ ok: true, plainPrintMode });
}
