import { NextResponse } from "next/server";
import { findBlingProductIdByCode } from "@/lib/bling-products";
import { findBlingProductStore, listBlingSalesChannels } from "@/lib/bling-product-stores";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

const fail = (error: string, status = 409) => NextResponse.json({ ok: false, error }, { status });

// As duas etapas só leem o Bling. Na confirmação, repetimos a conferência
// e gravamos apenas o ID local. Preços continuam exigindo uma nova prévia.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return fail("Não autenticado.", 401);
  if (isCliente(user)) return fail("Sem permissão.", 403);
  const { id: projectId } = await context.params;
  const project = await prisma.project.findUnique({
    where: { id: projectId }, select: { id: true, ownerId: true, archivedAt: true, erp: true }
  });
  if (!project || project.archivedAt || project.erp !== "bling") return fail("Projeto Bling indisponível.", 404);
  if (!(await ensureProjectAccess(user, project))) return fail("Sem acesso a este projeto.", 403);
  const body = await request.json().catch(() => null);
  if (typeof body?.itemId !== "string" || typeof body.sku !== "string" || !body.sku.trim()) {
    return fail("Informe o item da prévia e o SKU.", 400);
  }
  const batch = { projectId, requestedById: user.id, marketplace: "mercado_livre", status: "preview" as const };
  const item = await prisma.blingPricePushItem.findFirst({
    where: {
      id: body.itemId, status: "missing_product_id", blingProductId: null,
      batch: { ...batch, expiresAt: { gt: new Date() } }
    },
    select: {
      batchId: true, batch: { select: { blingStoreId: true } },
      productReview: { select: { id: true, projectId: true, sku: true, blingProductId: true } }
    }
  });
  const product = item?.productReview;
  if (!item || !product || product.projectId !== projectId || product.sku !== body.sku || product.blingProductId !== null) {
    return fail("Produto ou prévia alterados. Gere outra prévia.");
  }
  const storeId = item.batch.blingStoreId;
  const configQuery = {
    where: { projectId_marketplace: { projectId, marketplace: batch.marketplace } },
    select: { blingStoreId: true }
  };
  if ((await prisma.projectMarketplaceConfig.findUnique(configQuery))?.blingStoreId !== storeId) {
    return fail("O canal mudou. Gere outra prévia.");
  }

  const sku = body.sku.trim();
  let match: { productId: string; bindingId: string; code: string };
  try {
    const channels = await listBlingSalesChannels(projectId);
    if (!channels.some(c => c.id === storeId && c.situacao === 1)) return fail("Canal inativo ou indisponível.");
    const id = await findBlingProductIdByCode(sku, projectId);
    if (!id) return fail("SKU não encontrado no Bling.");
    const lookup = await findBlingProductStore(projectId, id, Number(storeId));
    if (lookup.status !== "found") return fail("O SKU precisa de um único vínculo com a loja no Bling.");
    const code = String(lookup.binding.codigo ?? "").trim();
    if (!/^MLB-?\d+$/i.test(code)) return fail("Não foi possível identificar um anúncio MLB neste vínculo.");
    match = { productId: String(id), bindingId: lookup.binding.id, code };
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Falha ao consultar o Bling.", 502);
  }

  const duplicate = {
    where: {
      projectId, id: { not: product.id },
      OR: [{ sku: { equals: sku, mode: "insensitive" as const } }, { blingProductId: match.productId }]
    },
    select: { id: true }
  };
  if (!body.confirm) {
    if (await prisma.productReview.findFirst(duplicate)) return fail("Outro produto do projeto já usa este SKU ou ID.");
    return NextResponse.json({ ok: true, match });
  }
  if (body.confirm.productId !== match.productId || body.confirm.bindingId !== match.bindingId ||
      body.confirm.code !== match.code) return fail("O vínculo mudou. Confira novamente.");

  try {
    await prisma.$transaction(async tx => {
      const current = await tx.projectMarketplaceConfig.findUnique(configQuery);
      if (current?.blingStoreId !== storeId || await tx.productReview.findFirst(duplicate)) throw new Error("conflict");
      const expired = await tx.blingPricePushBatch.updateMany({
        where: { id: item.batchId, ...batch, blingStoreId: storeId, expiresAt: { gt: new Date() } },
        data: { status: "expired" }
      });
      if (expired.count !== 1) throw new Error("conflict");
      const saved = await tx.productReview.updateMany({
        where: { id: product.id, projectId, sku: body.sku, blingProductId: null },
        data: { blingProductId: match.productId }
      });
      if (saved.count !== 1) throw new Error("conflict");
    }, { isolationLevel: "Serializable" });
  } catch {
    return fail("Não foi possível confirmar o vínculo. Confira o produto e refaça a prévia.");
  }
  return NextResponse.json({ ok: true, linked: true });
}
