import { NextResponse } from "next/server";
import { getProjectBlingApp, saveProjectBlingApp } from "@/lib/bling-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Salva o Client ID/Secret do app Bling de um projeto (por body.projectId ou atual).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const project = await resolveAccessibleProject(user, body?.projectId);
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });

  const clientId = String(body?.clientId || "").trim();
  const clientSecret = String(body?.clientSecret || "").trim();
  if (!clientId || !clientSecret) {
    return NextResponse.json({ ok: false, error: "Informe o Client ID e o Client Secret do app Bling." }, { status: 400 });
  }
  await saveProjectBlingApp(project.id, clientId, clientSecret);
  return NextResponse.json({ ok: true });
}

// Desconecta (limpa tokens, mantem clientId/secret) OU remove o app (?remove=1).
export async function DELETE(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const project = await resolveAccessibleProject(user, searchParams.get("projectId"));
  if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });

  const app = await getProjectBlingApp(project.id);
  if (!app) return NextResponse.json({ ok: true });

  if (searchParams.get("remove") === "1") {
    await prisma.projectBlingApp.delete({ where: { projectId: project.id } });
  } else {
    await prisma.projectBlingApp.update({
      where: { projectId: project.id },
      data: { accessToken: null, refreshToken: null, expiresAt: null, scope: null, accountName: null }
    });
  }
  return NextResponse.json({ ok: true });
}
