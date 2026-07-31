import { NextResponse } from "next/server";
import { PROJECT_COOKIE, ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Seleciona o projeto de trabalho atual (cookie de 90 dias).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const payload = await request.json().catch(() => ({}));
  const projectId = String(payload.projectId ?? "");
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const response = NextResponse.json({ ok: true, projectId: project.id, name: project.name });
  response.cookies.set(PROJECT_COOKIE, project.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 90 * 24 * 60 * 60
  });
  return response;
}
