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
  const role = payload.role === "admin" ? "admin" : "operador";

  if (!email || !email.includes("@")) return NextResponse.json({ ok: false, error: "Informe um e-mail valido." }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ ok: false, error: "Senha precisa de pelo menos 8 caracteres." }, { status: 400 });

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return NextResponse.json({ ok: false, error: "Ja existe usuario com esse e-mail." }, { status: 409 });

  const created = await prisma.user.create({
    data: { email, name: name || null, role, passwordHash: hashPassword(password) },
    select: { id: true, email: true, name: true, role: true }
  });
  return NextResponse.json({ ok: true, user: created });
}
