import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const includeResults = {
  results: {
    orderBy: [{ rowNumber: "asc" as const }, { createdAt: "asc" as const }],
    include: { competitors: { select: { isValidForPricing: true } } }
  }
};

// Fila de produtos para a busca em lote da extensao Chrome.
// mode=pending (padrao): apenas produtos sem nenhum concorrente valido.
// mode=all: todos os produtos da rodada.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const runId = searchParams.get("runId");
  const mode = searchParams.get("mode") === "all" ? "all" : "pending";

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const run = runId
    ? await prisma.pricingRun.findUnique({ where: { id: runId }, include: includeResults })
    : await prisma.pricingRun.findFirst({
        where: isAdmin(user) ? {} : { userId: user.id },
        orderBy: { createdAt: "desc" },
        include: includeResults
      });

  if (!run) {
    return NextResponse.json({ ok: false, error: "Nenhuma rodada de precificacao encontrada." }, { status: 404 });
  }

  const items = run.results
    .filter((result) => result.status === "ok")
    .filter((result) => mode === "all" || !result.competitors.some((competitor) => competitor.isValidForPricing))
    .map((result) => ({ id: result.id, name: result.productName }));

  return NextResponse.json({ ok: true, runId: run.id, mode, total: run.results.length, items });
}
