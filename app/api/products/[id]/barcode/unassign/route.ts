import { NextResponse } from "next/server";
import { unassignBarcodeFromProduct } from "@/lib/barcode-assignment";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem remover codigo interno." }, { status: 403 });
  }

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });

  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  if (!product.gtin) {
    return NextResponse.json({ ok: false, error: "Produto nao tem codigo pra remover." }, { status: 400 });
  }

  const outcome = await unassignBarcodeFromProduct(product);

  if (outcome.kind === "not-pool-code") {
    return NextResponse.json({ ok: false, error: "Esse codigo nao veio do nosso pool interno - nao da pra devolver." }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
