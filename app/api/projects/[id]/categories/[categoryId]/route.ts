import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";

async function ensureAccess(projectId: string, categoryId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return { error: NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 }) };
  }
  const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
  if (!category || category.projectId !== projectId) {
    return { error: NextResponse.json({ ok: false, error: "Categoria nao encontrada." }, { status: 404 }) };
  }
  return { project, category };
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const access = await ensureAccess(id, categoryId);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(id);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.needsExtraPhotos === "boolean") data.needsExtraPhotos = body.needsExtraPhotos;
  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  let category;
  try {
    category = await prisma.productCategory.update({ where: { id: categoryId }, data });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") {
      return NextResponse.json({ ok: false, error: "Ja existe uma categoria com esse nome." }, { status: 409 });
    }
    throw error;
  }

  // needsExtraPhotos mudou de valor: produtos existentes dessa categoria precisam
  // ganhar (false->true, com as 2 fotos ja configuradas) ou perder (true->false)
  // os slots 5/6 - mesmo helper que o upload de foto e a troca de categoria usam.
  if ("needsExtraPhotos" in data) {
    const products = await prisma.productReview.findMany({ where: { categoryId }, select: { id: true } });
    for (const product of products) {
      await syncCategoryReferenceSlots(product.id, category);
    }
  }

  return NextResponse.json({ ok: true, category });
}

// Apaga a categoria. Produtos que usavam ela ficam sem categoria (categoryId ->
// null, via onDelete: SetNull no schema) - nunca apaga produto nenhum. Slots 5/6
// dos produtos afetados sao removidos ANTES de apagar a categoria (sem categoria
// pra apontar a foto, os slots ficariam orfaos).
export async function DELETE(_request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const access = await ensureAccess(id, categoryId);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(id);
  if (gate) return gate;

  const products = await prisma.productReview.findMany({ where: { categoryId }, select: { id: true } });
  for (const product of products) {
    await syncCategoryReferenceSlots(product.id, null);
  }

  await prisma.productCategory.deleteMany({ where: { id: categoryId } });
  return NextResponse.json({ ok: true });
}
