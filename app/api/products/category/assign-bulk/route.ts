import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { syncCategoryReferenceSlots } from "@/lib/product-category-images";

// Reatribui categoria em massa aos produtos selecionados na aba de Produtos.
// Mesmo padrao de app/api/products/barcode/assign-bulk/route.ts (rota bulk no
// servidor, nao loop de fetch no cliente). categoryId null limpa a categoria
// (mesmo efeito de "sem categoria").
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Clientes nao podem mudar categoria." }, { status: 403 });

  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Nenhum projeto selecionado." }, { status: 400 });
  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;

  const payload = await request.json().catch(() => ({}));
  const productIds: string[] = Array.isArray(payload.productIds) ? payload.productIds.filter((id: unknown) => typeof id === "string") : [];
  if (payload.categoryId != null && typeof payload.categoryId !== "string") {
    return NextResponse.json({ ok: false, error: "categoryId invalido." }, { status: 400 });
  }
  const categoryId: string | null = payload.categoryId ?? null;
  if (!productIds.length) return NextResponse.json({ ok: false, error: "Selecione ao menos um produto." }, { status: 400 });

  let category: { id: string; projectId: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null } | null = null;
  if (categoryId) {
    category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.projectId !== project.id) {
      return NextResponse.json({ ok: false, error: "Categoria invalida para este projeto." }, { status: 400 });
    }
  }

  const products = await prisma.productReview.findMany({
    where: { id: { in: productIds }, projectId: project.id },
    select: { id: true }
  });

  if (products.length) {
    await prisma.productReview.updateMany({ where: { id: { in: products.map((p) => p.id) } }, data: { categoryId, manualReferenceMode: false } });
  }
  for (const product of products) {
    await syncCategoryReferenceSlots(product.id, category);
  }

  return NextResponse.json({ ok: true, updated: products.length });
}
