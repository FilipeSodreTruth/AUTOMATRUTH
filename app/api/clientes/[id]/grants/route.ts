import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Concede um pacote (venda ou renovacao). O ledger e APPEND-ONLY: renovar e
// inserir outra linha, nunca editar a anterior - o historico comercial fica.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!isAdmin(user)) {
    return NextResponse.json({ ok: false, error: "Apenas o admin concede pacotes." }, { status: 403 });
  }

  const { id } = await context.params;
  const account = await prisma.clientAccount.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!account) return NextResponse.json({ ok: false, error: "Conta cliente não encontrada." }, { status: 404 });

  const payload = await request.json().catch(() => ({}));
  const credits = Math.trunc(Number(payload.credits));
  const accessDays = Math.trunc(Number(payload.accessDays));
  if (!Number.isFinite(credits) || credits <= 0) {
    return NextResponse.json({ ok: false, error: "Quantidade de cadastros precisa ser maior que zero." }, { status: 400 });
  }
  if (!Number.isFinite(accessDays) || accessDays <= 0) {
    return NextResponse.json({ ok: false, error: "Prazo de acesso precisa ser maior que zero." }, { status: 400 });
  }

  const amountBrlRaw = Number(payload.amountBrl);
  const amountBrl = payload.amountBrl === undefined || payload.amountBrl === null || payload.amountBrl === "" || !Number.isFinite(amountBrlRaw)
    ? null
    : amountBrlRaw;
  const note = String(payload.note ?? "").trim() || null;

  const grant = await prisma.creditGrant.create({
    data: { clientAccountId: id, credits, accessDays, amountBrl, grantedByEmail: user!.email, note },
  });

  await logAudit(user, {
    action: "client.grant",
    targetType: "clientAccount",
    targetId: id,
    targetName: account.name,
    detail: { credits, accessDays, amountBrl },
  });

  return NextResponse.json({ ok: true, grant });
}
