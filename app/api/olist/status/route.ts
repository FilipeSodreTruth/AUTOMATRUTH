import { NextResponse } from "next/server";
import { getOlistConnectionStatus } from "@/lib/olist-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Status do Olist de um projeto: por ?projectId= (com acesso) ou o projeto atual.
export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
    const requestedId = new URL(request.url).searchParams.get("projectId");
    const project = await resolveAccessibleProject(user, requestedId);
    if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });
    const status = await getOlistConnectionStatus(project.id);
    return NextResponse.json({ ok: true, projectName: project.name, ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
