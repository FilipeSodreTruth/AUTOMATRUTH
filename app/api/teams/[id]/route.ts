import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await getSessionUser();
  if (!isAdmin(admin)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const { id } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof payload.name === "string" && payload.name.trim()) data.name = payload.name.trim();
  if (typeof payload.keyEnvVar === "string" && payload.keyEnvVar.trim()) data.keyEnvVar = payload.keyEnvVar.trim();
  // String vazia LIMPA o email (vira null) - por isso nao usa o mesmo `.trim()`
  // truthy dos campos acima, que so aceitam valor novo.
  if (typeof payload.billingEmail === "string") data.billingEmail = payload.billingEmail.trim() || null;
  if (typeof payload.active === "boolean") data.active = payload.active;
  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: "Nada para atualizar." }, { status: 400 });

  const updated = await prisma.team.update({
    where: { id }, data,
    select: { id: true, name: true, keyEnvVar: true, billingEmail: true, active: true },
  });
  const present = Boolean((process.env[updated.keyEnvVar] || "").trim());
  return NextResponse.json({ ok: true, team: { ...updated, keyPresent: present } });
}

// Exclui um time. Os usuarios do time ficam sem time (User.teamId -> null, via
// onDelete: SetNull). deleteMany nao lanca se o id nao existir (count 0 -> 404).
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await getSessionUser();
  if (!isAdmin(admin)) return NextResponse.json({ ok: false, error: "Apenas o admin gerencia times." }, { status: 403 });

  const { id } = await context.params;
  const res = await prisma.team.deleteMany({ where: { id } });
  if (!res.count) return NextResponse.json({ ok: false, error: "Time nao encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
