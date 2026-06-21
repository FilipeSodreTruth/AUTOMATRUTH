import { NextResponse } from "next/server";
import { buildBlingAuthorizationUrl, getProjectBlingApp } from "@/lib/bling-client";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Inicia o OAuth do Bling do PROJETO ATUAL: usa o clientId cadastrado e leva o
// projectId no state, para o callback saber em qual projeto salvar o token.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de conectar o Bling." }, { status: 400 });
  }
  const app = await getProjectBlingApp(project.id);
  if (!app?.clientId) {
    return NextResponse.json({ ok: false, error: "Cadastre o Client ID e Secret do Bling deste projeto antes de conectar." }, { status: 400 });
  }
  return NextResponse.redirect(buildBlingAuthorizationUrl(app.clientId, project.id));
}
