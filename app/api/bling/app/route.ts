import { NextResponse } from "next/server";
import { getProjectBlingApp, saveProjectBlingApp } from "@/lib/bling-client";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

async function currentProject() {
  const user = await getSessionUser();
  return user ? getCurrentProject(user) : null;
}

// Salva o Client ID/Secret do app Bling do projeto atual.
export async function POST(request: Request) {
  const project = await currentProject();
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const clientId = String(body?.clientId || "").trim();
  const clientSecret = String(body?.clientSecret || "").trim();
  if (!clientId || !clientSecret) {
    return NextResponse.json({ ok: false, error: "Informe o Client ID e o Client Secret do app Bling." }, { status: 400 });
  }
  await saveProjectBlingApp(project.id, clientId, clientSecret);
  return NextResponse.json({ ok: true });
}

// Desconecta (mantem o clientId/secret, limpa os tokens) OU remove o app.
export async function DELETE(request: Request) {
  const project = await currentProject();
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const app = await getProjectBlingApp(project.id);
  if (!app) return NextResponse.json({ ok: true });

  const { searchParams } = new URL(request.url);
  if (searchParams.get("remove") === "1") {
    await prisma.projectBlingApp.delete({ where: { projectId: project.id } });
  } else {
    await prisma.projectBlingApp.update({
      where: { projectId: project.id },
      data: { accessToken: null, refreshToken: null, expiresAt: null, scope: null }
    });
  }
  return NextResponse.json({ ok: true });
}
