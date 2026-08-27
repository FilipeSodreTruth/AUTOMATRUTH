import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Presenca da env da chave (NUNCA o valor) - a chave paga fica so no servidor.
function keyPresent(keyEnvVar: string): boolean {
  return Boolean((process.env[keyEnvVar] || "").trim());
}

export async function GET() {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const teams = await prisma.team.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, keyEnvVar: true, billingEmail: true, active: true, _count: { select: { members: true } } },
  });
  return NextResponse.json({
    ok: true,
    teams: teams.map((t) => ({
      id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, billingEmail: t.billingEmail, active: t.active,
      keyPresent: keyPresent(t.keyEnvVar), members: t._count.members,
    })),
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const name = String(payload.name ?? "").trim();
  const keyEnvVar = String(payload.keyEnvVar ?? "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome do time." }, { status: 400 });
  if (!keyEnvVar) return NextResponse.json({ ok: false, error: "Informe o nome da env da chave (ex.: TEAM_1_KEY)." }, { status: 400 });

  const created = await prisma.team.create({
    data: { name, keyEnvVar },
    select: { id: true, name: true, keyEnvVar: true, active: true },
  });
  return NextResponse.json({ ok: true, team: { ...created, keyPresent: keyPresent(created.keyEnvVar), members: 0 } });
}
