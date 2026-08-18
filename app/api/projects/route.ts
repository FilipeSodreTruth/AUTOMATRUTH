import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { normalizeErp } from "@/lib/erp";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const projects = await prisma.project.findMany({
    where: {
      ...(isAdmin(user) ? {} : { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }] }),
      deletedAt: null
    },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
    include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
  });

  return NextResponse.json({ ok: true, projects });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const payload = await request.json().catch(() => ({}));
  const name = String(payload.name ?? "").trim();
  const description = String(payload.description ?? "").trim();
  const erp = normalizeErp(payload.erp);
  const baseOnly = payload.baseOnly === true;
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome do projeto." }, { status: 400 });

  const project = await prisma.project.create({
    data: { name, description: description || null, ownerId: user.id, erp, ...(baseOnly ? { baseOnly: true } : {}) }
  });

  return NextResponse.json({ ok: true, project });
}
