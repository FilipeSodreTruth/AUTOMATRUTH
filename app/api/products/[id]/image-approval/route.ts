import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Libera (ou pausa) a geracao de imagens do produto. O robo so pega o produto no
// /pending quando imageGenApproved = true - assim a geracao so comeca depois que o
// usuario confirma as fotos de referencia.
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
  const approved = Boolean(body?.approved);
  // Liberar de novo limpa um eventual bloqueio anterior (ex.: trocou pra outras
  // fotos) E zera a escada de conteudo sensivel: sem isso o produto ficaria preso
  // no ultimo degrau (peca sem modelo) para sempre, mesmo depois de o operador
  // trocar a foto de referencia. O plainPrintMode NAO e zerado de proposito - a
  // estampa continua sendo licenciada depois de re-liberar.
  await prisma.productReview.update({
    where: { id },
    data: { imageGenApproved: approved, ...(approved ? { imageGenError: null, sensitiveSceneLevel: 0, blockRetryCount: 0 } : {}) }
  });
  return NextResponse.json({ ok: true, imageGenApproved: approved });
}
