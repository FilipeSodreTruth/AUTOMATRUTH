import { NextResponse } from "next/server";
import { assignBarcodeToProduct } from "@/lib/barcode-assignment";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem atribuir codigo interno." }, { status: 403 });
  }

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });

  let project: { id: string; name: string; ownerId: string } | null = null;
  if (product.projectId) {
    project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  if (product.gtin) {
    return NextResponse.json({ ok: false, error: "Produto ja tem GTIN preenchido." }, { status: 400 });
  }

  const outcome = await assignBarcodeToProduct(product, project?.name ?? null, user);

  if (outcome.kind === "empty") {
    return NextResponse.json({ ok: false, error: "Sem codigos disponiveis no banco. Avise o admin." }, { status: 409 });
  }
  if (outcome.kind === "race") {
    return NextResponse.json({ ok: false, error: "Produto ja recebeu GTIN em outra requisicao. Recarregue a pagina." }, { status: 409 });
  }

  return NextResponse.json({ ok: true, code: outcome.code });
}
