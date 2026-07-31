import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia usuarios." }, { status: 403 });

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, name: true, role: true, createdAt: true, _count: { select: { projects: true } } }
  });
  return NextResponse.json({ ok: true, users });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia usuarios." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const email = String(payload.email ?? "").trim().toLowerCase();
  const password = String(payload.password ?? "");
  const name = String(payload.name ?? "").trim();
  const role = payload.role === "admin" ? "admin" : payload.role === "cliente" ? "cliente" : "operador";
  const clientAccountId = payload.clientAccountId ? String(payload.clientAccountId) : null;
  const teamId = payload.teamId ? String(payload.teamId) : null;

  if (!email || !email.includes("@")) return NextResponse.json({ ok: false, error: "Informe um e-mail valido." }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ ok: false, error: "Senha precisa de pelo menos 8 caracteres." }, { status: 400 });

  // Login de cliente sem conta nao teria pacote para consumir; sem time nao
  // teria conta OpenAI para gerar as 4 fotos. Os dois sao obrigatorios.
  if (role === "cliente") {
    if (!clientAccountId) {
      return NextResponse.json({ ok: false, error: "Usuário cliente precisa de uma conta cliente." }, { status: 400 });
    }
    if (!teamId) {
      return NextResponse.json(
        { ok: false, error: "Usuário cliente precisa de um time (conta OpenAI) para gerar as 4 fotos." },
        { status: 400 }
      );
    }
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return NextResponse.json({ ok: false, error: "Ja existe usuario com esse e-mail." }, { status: 409 });

  if (clientAccountId) {
    const account = await prisma.clientAccount.findUnique({ where: { id: clientAccountId }, select: { id: true } });
    if (!account) return NextResponse.json({ ok: false, error: "Conta cliente não encontrada." }, { status: 400 });
  }
  if (teamId) {
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
    if (!team) return NextResponse.json({ ok: false, error: "Time não encontrado." }, { status: 400 });
  }

  const created = await prisma.user.create({
    data: { email, name: name || null, role, clientAccountId, teamId, passwordHash: hashPassword(password) },
    select: { id: true, email: true, name: true, role: true, clientAccountId: true, teamId: true }
  });
  return NextResponse.json({ ok: true, user: created });
}
