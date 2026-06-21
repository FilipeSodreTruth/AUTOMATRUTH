import { NextResponse } from "next/server";
import { buildBlingAuthorizationUrl, getProjectBlingApp } from "@/lib/bling-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Inicia o OAuth do Bling de um projeto (por ?projectId= ou o projeto atual):
// usa o clientId cadastrado e leva o projectId no state para o callback salvar.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const requestedId = new URL(request.url).searchParams.get("projectId");
  const project = await resolveAccessibleProject(user, requestedId);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de conectar o Bling." }, { status: 400 });
  }
  const app = await getProjectBlingApp(project.id);
  if (!app?.clientId) {
    return NextResponse.json({ ok: false, error: "Cadastre o Client ID e Secret do Bling deste projeto antes de conectar." }, { status: 400 });
  }
  return NextResponse.redirect(buildBlingAuthorizationUrl(app.clientId, project.id));
}
