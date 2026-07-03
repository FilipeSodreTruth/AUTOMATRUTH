import { NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

// Trocar senha e/ou papel de um usuario (apenas admin).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await getSessionUser();
  if (!isAdmin(admin)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia usuarios." }, { status: 403 });

  const { id } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};

  if (typeof payload.password === "string" && payload.password) {
    if (payload.password.length < 8) {
      return NextResponse.json({ ok: false, error: "Senha precisa de pelo menos 8 caracteres." }, { status: 400 });
    }
    data.passwordHash = hashPassword(payload.password);
  }
  if (payload.role === "admin" || payload.role === "operador") {
    if (id === admin!.id && payload.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Voce nao pode remover o proprio papel de admin." }, { status: 400 });
    }
    data.role = payload.role;
  }
  if (typeof payload.name === "string") data.name = payload.name.trim() || null;

  if ("teamId" in payload) {
    const teamId = payload.teamId;
    if (teamId === null || teamId === "") {
      data.teamId = null;
    } else if (typeof teamId === "string") {
      const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
      if (!team) return NextResponse.json({ ok: false, error: "Time nao encontrado." }, { status: 400 });
      data.teamId = teamId;
    }
  }

  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  const updated = await prisma.user.update({
    where: { id },
    data,
    select: { id: true, email: true, name: true, role: true, teamId: true }
  });
  return NextResponse.json({ ok: true, user: updated });
}
