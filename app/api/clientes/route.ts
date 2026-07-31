import { NextResponse } from "next/server";
import { getAccountUsage } from "@/lib/client-account-db";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const NEGADO = { ok: false, error: "Apenas o admin gerencia contas de cliente." };

// Lista as contas cliente com o uso DERIVADO (saldo, prazo, estado). O uso nao
// esta no banco: cada conta e recalculada dos ledgers na hora.
export async function GET() {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json(NEGADO, { status: 403 });

  const accounts = await prisma.clientAccount.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      notes: true,
      suspendedAt: true,
      createdAt: true,
      users: { select: { id: true, email: true, name: true }, orderBy: { email: "asc" } },
    },
  });

  const comUso = await Promise.all(
    accounts.map(async (account) => ({ ...account, usage: await getAccountUsage(account.id) }))
  );
  return NextResponse.json({ ok: true, accounts: comUso });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json(NEGADO, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const name = String(payload.name ?? "").trim();
  const notes = String(payload.notes ?? "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome da conta cliente." }, { status: 400 });

  const account = await prisma.clientAccount.create({ data: { name, notes: notes || null } });
  return NextResponse.json({ ok: true, account });
}
