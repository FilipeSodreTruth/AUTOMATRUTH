import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const payload = await request.json().catch(() => ({}));
  const run = await prisma.pricingRun.create({
    data: {
      name: payload.name || `Precificacao ${new Date().toLocaleString("pt-BR")}`,
      userId: user?.id ?? null,
      totalRows: Number(payload.totalRows || 0),
      status: "processing"
    }
  });

  return NextResponse.json({ ok: true, runId: run.id });
}

export async function PATCH(request: Request) {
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
  // Cada usuario limpa apenas as proprias rodadas; admin limpa todas.
  const deleted = await prisma.pricingRun.deleteMany({ where: isAdmin(user) ? {} : { userId: user.id } });
  return NextResponse.json({ ok: true, deleted: deleted.count });
}
