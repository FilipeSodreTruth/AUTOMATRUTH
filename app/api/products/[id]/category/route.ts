import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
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
    await prisma.productReview.update({ where: { id }, data: { categoryId } });
    if (category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
      const refs: [string, string] = [category.referencePhoto1Url, category.referencePhoto2Url];
      for (let i = 0; i < REFERENCE_SLOTS.length; i++) {
        const slot = REFERENCE_SLOTS[i];
        await prisma.productImage.upsert({
          where: { productReviewId_slot: { productReviewId: id, slot } },
          create: { productReviewId: id, slot, label: i === 0 ? "Referência 1" : "Referência 2", status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null },
          update: { status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null }
        });
      }
      return NextResponse.json({ ok: true });
    }
  } else {
    await prisma.productReview.update({ where: { id }, data: { categoryId: null } });
  }

  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot: { in: [...REFERENCE_SLOTS] } } });
  return NextResponse.json({ ok: true });
}
