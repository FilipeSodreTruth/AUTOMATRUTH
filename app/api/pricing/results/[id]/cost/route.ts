import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

// Edicao manual do custo, valida pra qualquer marketplace (o custo e do
// produto, nao do canal). Reimportar do Bling continua sobrescrevendo
// sempre que o Bling tiver um valor - igual ja acontecia antes.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const body = await request.json().catch(() => null) as { cost?: unknown } | null;
  const cost = parseBrazilianNumber(body?.cost);
  if (cost == null || cost <= 0) {
    return NextResponse.json({ ok: false, error: "Custo inválido." }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await prisma.pricingProductResult.findUnique({
    where: { id },
    include: { pricingRun: { include: { project: true } }, productReview: true }
  });
  const project = result?.pricingRun.project;
  if (!result || !project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Resultado não encontrado." }, { status: 404 });
  }

  const costChanged = result.productReview?.cost !== cost;

  await prisma.$transaction(async (database) => {
    await database.pricingProductResult.update({
      where: { id: result.id },
      data: { cost }
    });
    if (!result.productReviewId) return;
    const raw = fromJsonString<Record<string, unknown>>(
      result.productReview?.rawSpreadsheetData ?? null,
      {}
    );
    raw.Custo = cost;
    await database.productReview.update({
      where: { id: result.productReviewId },
      data: { cost, rawSpreadsheetData: toJsonString(raw) }
    });
    // Custo mudou -> a aprovação anterior foi calculada com margem errada.
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: result.productReviewId, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
  });

  return NextResponse.json({ ok: true, cost });
}
