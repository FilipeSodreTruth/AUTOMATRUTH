import { NextResponse } from "next/server";
import { canManageErpConnection } from "@/lib/erp-connection-access";
import { getProjectOlistApp, saveProjectOlistApp } from "@/lib/olist-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Salva o Client ID/Secret do app Olist de um projeto (por body.projectId ou atual).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const project = await resolveAccessibleProject(user, body?.projectId);
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });
  if (!canManageErpConnection({ role: user.role, isProjectOwner: project.ownerId === user.id })) {
    return NextResponse.json(
      { ok: false, error: "Sem permissao para gerenciar a conexao Olist deste projeto." },
      { status: 403 }
    );
  }

  const clientId = String(body?.clientId || "").trim();
  const clientSecret = String(body?.clientSecret || "").trim();
  if (!clientId || !clientSecret) {
    return NextResponse.json({ ok: false, error: "Informe o Client ID e o Client Secret do app Olist (criado na conta Tiny do cliente)." }, { status: 400 });
  }
  await saveProjectOlistApp(project.id, clientId, clientSecret);
  return NextResponse.json({ ok: true });
}

// Desconecta (limpa tokens, mantem clientId/secret) OU remove o app (?remove=1).
export async function DELETE(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const project = await resolveAccessibleProject(user, searchParams.get("projectId"));
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });
  if (!canManageErpConnection({ role: user.role, isProjectOwner: project.ownerId === user.id })) {
    return NextResponse.json(
      { ok: false, error: "Sem permissao para gerenciar a conexao Olist deste projeto." },
      { status: 403 }
    );
  }

  const app = await getProjectOlistApp(project.id);
  if (!app) return NextResponse.json({ ok: true });

  if (searchParams.get("remove") === "1") {
    await prisma.projectOlistApp.delete({ where: { projectId: project.id } });
  } else {
    await prisma.projectOlistApp.update({
      where: { projectId: project.id },
      data: { accessToken: null, refreshToken: null, expiresAt: null, refreshTokenExpiresAt: null, scope: null, accountName: null }
    });
  }
  return NextResponse.json({ ok: true });
}
