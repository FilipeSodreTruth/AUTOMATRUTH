import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertReferenceSlot, clearReferenceSlot } from "@/lib/product-category-images";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, manualReferencePhoto1Url: true, manualReferencePhoto2Url: true }
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Liga/desliga o modo "foto manual" (slots 5/6 definidos so para este produto,
// fora da categoria - mutuamente exclusivo com categoryId). Ligar limpa a
// categoria e reaplica as fotos manuais ja guardadas (se houver, cada slot
// independente); desligar limpa os slots 5/6 (nao apaga as URLs manuais
// guardadas - ficam prontas se o operador voltar pro modo manual depois).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const enabled = Boolean(body?.enabled);

  await prisma.productReview.update({
    where: { id },
    data: { manualReferenceMode: enabled, categoryId: enabled ? null : undefined }
  });

  if (enabled) {
    if (product.manualReferencePhoto1Url) await upsertReferenceSlot(id, REFERENCE_SLOTS[0], product.manualReferencePhoto1Url);
    else await clearReferenceSlot(id, REFERENCE_SLOTS[0]);
    if (product.manualReferencePhoto2Url) await upsertReferenceSlot(id, REFERENCE_SLOTS[1], product.manualReferencePhoto2Url);
    else await clearReferenceSlot(id, REFERENCE_SLOTS[1]);
  } else {
    await clearReferenceSlot(id, REFERENCE_SLOTS[0]);
    await clearReferenceSlot(id, REFERENCE_SLOTS[1]);
  }

  return NextResponse.json({ ok: true });
}
