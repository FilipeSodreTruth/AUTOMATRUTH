import { NextResponse } from "next/server";
import { canManageCollaborators } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Lista colaboradores atuais de um projeto + usuarios elegiveis pra
// adicionar (role "operador", exclui dono e quem ja colabora). Admin ja tem
// acesso a tudo, entao nunca aparece na lista de elegiveis (nao faz sentido
// "convidar" quem ja acessa por privilegio).
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  const rows = await prisma.projectCollaborator.findMany({
    where: { projectId: id },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { addedAt: "asc" }
  });
  const collaboratorIds = rows.map((row) => row.userId);

  const addableUsers = await prisma.user.findMany({
    where: { role: "operador", id: { notIn: [project.ownerId, ...collaboratorIds] } },
    select: { id: true, name: true, email: true },
    orderBy: { email: "asc" }
  });
  // Prisma devolve `id` (chave do User) - mapeia pra `userId` pra bater com
  // o mesmo nome de campo usado em `collaborators` (o painel consome os dois
  // arrays com a mesma chave).
  const addable = addableUsers.map((u) => ({ userId: u.id, name: u.name, email: u.email }));

  return NextResponse.json({
    ok: true,
    collaborators: rows.map((row) => ({
      userId: row.userId,
      name: row.user.name,
      email: row.user.email,
      addedAt: row.addedAt.toISOString()
    })),
    addable
  });
}

// Adiciona um operador como colaborador (acesso igual ao dono). Idempotente
// via upsert - adicionar quem ja e colaborador nao quebra.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const project = await prisma.project.findUnique({ where: { id } });
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  if (!canManageCollaborators(user, project)) {
    return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const userId = String(body.userId ?? "").trim();
  if (!userId) return NextResponse.json({ ok: false, error: "Informe o usuario." }, { status: 400 });
  if (userId === project.ownerId) {
    return NextResponse.json({ ok: false, error: "O dono ja tem acesso ao proprio projeto." }, { status: 400 });
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target || target.role !== "operador") {
    return NextResponse.json({ ok: false, error: "Usuario invalido para colaboracao." }, { status: 400 });
  }

  await prisma.projectCollaborator.upsert({
    where: { projectId_userId: { projectId: id, userId } },
    create: { projectId: id, userId, addedByUserId: user.id },
    update: {}
  });

  return NextResponse.json({ ok: true });
}
