import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { getAccountUsage } from "@/lib/client-account-db";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const NEGADO = { ok: false, error: "Apenas o admin gerencia contas de cliente." };
const NAO_ENCONTRADA = { ok: false, error: "Conta cliente não encontrada." };
const CONSUMOS_NA_TELA = 100;

// Detalhe da conta: uso derivado + o ledger de vendas + os ultimos consumos.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json(NEGADO, { status: 403 });

  const { id } = await context.params;
  const account = await prisma.clientAccount.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      notes: true,
      suspendedAt: true,
      createdAt: true,
      users: { select: { id: true, email: true, name: true }, orderBy: { email: "asc" } },
    },
  });
  if (!account) return NextResponse.json(NAO_ENCONTRADA, { status: 404 });

  const [usage, grants, consumptions] = await Promise.all([
    getAccountUsage(id),
    prisma.creditGrant.findMany({ where: { clientAccountId: id }, orderBy: { createdAt: "desc" } }),
    prisma.creditConsumption.findMany({
      where: { clientAccountId: id },
      orderBy: { createdAt: "desc" },
      take: CONSUMOS_NA_TELA,
    }),
  ]);

  return NextResponse.json({ ok: true, account, usage, grants, consumptions });
}

// Renomear, anotar e suspender/reativar. Suspensao e o unico bloqueio MANUAL:
// independe de saldo e prazo, entao vai para a trilha de auditoria.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json(NEGADO, { status: 403 });

  const { id } = await context.params;
  const account = await prisma.clientAccount.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!account) return NextResponse.json(NAO_ENCONTRADA, { status: 404 });

  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};

  if (typeof payload.name === "string") {
    const name = payload.name.trim();
    if (!name) return NextResponse.json({ ok: false, error: "Informe o nome da conta cliente." }, { status: 400 });
    data.name = name;
  }
  if (typeof payload.notes === "string") data.notes = payload.notes.trim() || null;
  if (payload.suspended === true) data.suspendedAt = new Date();
  if (payload.suspended === false) data.suspendedAt = null;

  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  await prisma.clientAccount.update({ where: { id }, data });

  if (payload.suspended === true || payload.suspended === false) {
    await logAudit(user, {
      action: payload.suspended ? "client.suspend" : "client.reactivate",
      targetType: "clientAccount",
      targetId: id,
      targetName: account.name,
    });
  }
  return NextResponse.json({ ok: true });
}
