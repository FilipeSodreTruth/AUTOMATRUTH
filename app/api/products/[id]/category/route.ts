import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Troca a categoria do produto - substitui o upload manual de referencia (slots
// 5/6). Categoria com as 2 fotos configuradas regenera os slots (mesmo upsert que
// a rota antiga fazia); sem as 2 fotos, ou categoria sem needsExtraPhotos, ou
// categoryId null: remove os slots 5/6 existentes.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const categoryId: string | null = body?.categoryId ?? null;

  if (categoryId) {
    const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.projectId !== access.product!.projectId) {
      return NextResponse.json({ ok: false, error: "Categoria invalida para este projeto." }, { status: 400 });
    }
    await prisma.productReview.update({ where: { id }, data: { categoryId, manualReferenceMode: false } });
    await syncCategoryReferenceSlots(id, category);
  } else {
    await prisma.productReview.update({ where: { id }, data: { categoryId: null, manualReferenceMode: false } });
    await syncCategoryReferenceSlots(id, null);
  }

  return NextResponse.json({ ok: true });
}
