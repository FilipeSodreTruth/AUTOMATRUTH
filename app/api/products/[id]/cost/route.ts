import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

// Edicao manual do custo direto pelo productReviewId - usada pela grade de
// preco manual, que roda ANTES de existir qualquer PricingProductResult (por
// isso nao reusa /api/pricing/results/[id]/cost, que depende de um resultado
// ja persistido). Mesma logica de persistencia: grava ProductReview.cost +
// rawSpreadsheetData.Custo, invalida aprovacoes aprovadas quando o custo muda.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as { cost?: unknown } | null;
  const cost = parseBrazilianNumber(body?.cost);
  if (cost == null || cost <= 0) {
    return NextResponse.json({ ok: false, error: "Custo inválido." }, { status: 400 });
  }

  const { id } = await context.params;
  const productReview = await prisma.productReview.findUnique({
    where: { id },
    include: { project: true }
  });
  if (!productReview || !productReview.project || !(await ensureProjectAccess(user, productReview.project))) {
    return NextResponse.json({ ok: false, error: "Produto não encontrado." }, { status: 404 });
  }

  const costChanged = productReview.cost !== cost;

  await prisma.$transaction(async (database) => {
    const raw = fromJsonString<Record<string, unknown>>(productReview.rawSpreadsheetData, {});
    raw.Custo = cost;
    await database.productReview.update({
      where: { id },
      data: { cost, rawSpreadsheetData: toJsonString(raw) }
    });
    // Custo mudou -> qualquer aprovacao anterior foi calculada com margem errada.
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: id, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
  });

  return NextResponse.json({ ok: true, cost });
}
