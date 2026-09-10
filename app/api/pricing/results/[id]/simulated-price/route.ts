import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

// Salva o preco de venda digitado no "Simular anuncio" (ao sair do campo), pra
// ele sobreviver ao F5. Nao mexe no suggestedPrice nem na aprovacao.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = await request.json().catch(() => null) as { price?: unknown } | null;
  const price = parseBrazilianNumber(body?.price);
  if (price == null || price <= 0) {
    return NextResponse.json({ ok: false, error: "Preço inválido." }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await prisma.pricingProductResult.findUnique({
    where: { id },
    include: { pricingRun: { include: { project: true } } }
  });
  const canEdit = result && (result.pricingRun.project
    ? await ensureProjectAccess(user, result.pricingRun.project)
    : isAdmin(user) || result.pricingRun.userId === user.id);
  if (!result || !canEdit) {
    return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  }

  await prisma.pricingProductResult.update({ where: { id }, data: { simulatedPrice: price } });
  return NextResponse.json({ ok: true, price });
}
