import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Atribui manualmente o proximo codigo de barra disponivel do pool interno a
// um produto sem GTIN. Permanente: o codigo NUNCA volta pro pool, mesmo que o
// GTIN do produto seja trocado depois por um valor real do fornecedor.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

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

  const code = await prisma.$transaction(async (database) => {
    // Compare-and-swap: findFirst + updateMany condicional no status. Se dois
    // operadores clicarem ao mesmo tempo, o updateMany do segundo casa 0 linhas
    // (o Postgres re-avalia o WHERE apos esperar o lock do primeiro) e o loop
    // tenta o proximo codigo disponivel - nunca os dois saem com o mesmo codigo.
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await database.barcodePoolCode.findFirst({
        where: { status: "available" },
        orderBy: { importedAt: "asc" }
      });
      if (!next) return null;

      const result = await database.barcodePoolCode.updateMany({
        where: { id: next.id, status: "available" },
        data: {
          status: "assigned",
          assignedAt: new Date(),
          assignedProductReviewId: product.id,
          assignedProductSku: product.sku,
          assignedProjectId: product.projectId,
          assignedProjectName: project?.name ?? null,
          assignedByUserId: user.id,
          assignedByUserEmail: user.email
        }
      });
      if (result.count === 1) {
        await database.productReview.update({ where: { id: product.id }, data: { gtin: next.code } });
        return next.code as string;
      }
    }
    return null;
  });

  if (!code) {
    return NextResponse.json({ ok: false, error: "Sem codigos disponiveis no banco. Avise o admin." }, { status: 409 });
  }

  return NextResponse.json({ ok: true, code });
}
