import { NextResponse } from "next/server";

import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string }> };
const LISTING_TYPES = new Set(["gold_special", "gold_pro"]);

export async function PATCH(request: Request, context: RouteContext) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const body = await request.json().catch(() => null) as { listingTypeId?: unknown } | null;
  if (!body || typeof body.listingTypeId !== "string" || !LISTING_TYPES.has(body.listingTypeId)) {
    return NextResponse.json({ ok: false, error: "Tipo de anuncio invalido." }, { status: 400 });
  }

  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({ where: { id }, include: { project: true } });
  if (!product || !product.project || !(await ensureProjectAccess(user, product.project))) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  }

  await prisma.productReview.update({
    where: { id },
    data: { pricingListingTypeId: body.listingTypeId }
  });

  return NextResponse.json({ ok: true, listingTypeId: body.listingTypeId });
}
