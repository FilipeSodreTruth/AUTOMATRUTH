import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// Progresso de uma rodada em andamento (polling do "Gerar precificação" -
// generate-ml-prices/shopee-prices/tiktok-prices atualizam processedRows por
// lote). So os campos necessarios pro loading visual, nada de dados do produto.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const runId = new URL(request.url).searchParams.get("id");
  if (!runId) return NextResponse.json({ ok: false, error: "id obrigatorio." }, { status: 400 });

  const run = await prisma.pricingRun.findUnique({
    where: { id: runId },
    include: { project: true }
  });
  const accessible = run && (
    run.project ? (await ensureProjectAccess(user, run.project)) : (isAdmin(user) || run.userId === user.id)
  );
  if (!accessible) {
    return NextResponse.json({ ok: false, error: "Rodada nao encontrada." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    id: run.id,
    status: run.status,
    totalRows: run.totalRows,
    processedRows: run.processedRows,
    okRows: run.okRows,
    errorRows: run.errorRows,
    skippedRows: run.skippedRows
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const run = await prisma.pricingRun.create({
    data: {
      name: payload.name || `Precificacao ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      userId: user?.id ?? null,
      totalRows: Number(payload.totalRows || 0),
      status: "processing"
    }
  });

  return NextResponse.json({ ok: true, runId: run.id });
}

export async function PATCH(request: Request) {
  const user = await getSessionUser();
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const payload = await request.json();
  const runId = String(payload.runId || "");
  if (!runId) return NextResponse.json({ ok: false, error: "runId obrigatorio." }, { status: 400 });

  const run = await prisma.pricingRun.update({
    where: { id: runId },
    data: { status: payload.status || "completed" }
  });

  return NextResponse.json({ ok: true, run });
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  // Cada usuario limpa apenas as proprias rodadas; admin limpa todas.
  const deleted = await prisma.pricingRun.deleteMany({ where: isAdmin(user) ? {} : { userId: user.id } });
  return NextResponse.json({ ok: true, deleted: deleted.count });
}
