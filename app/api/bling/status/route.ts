import { NextResponse } from "next/server";
import { blingRedirectUri, getBlingConnectionStatus } from "@/lib/bling-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Status do Bling de um projeto: por ?projectId= (com acesso) ou o projeto atual.
export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
    const requestedId = new URL(request.url).searchParams.get("projectId");
    const project = await resolveAccessibleProject(user, requestedId);
    if (!project) return NextResponse.json({ ok: false, error: "Projeto nao encontrado ou sem acesso." }, { status: 400 });
    const status = await getBlingConnectionStatus(project.id);
    // redirectUri REAL do servidor (respeita BLING_REDIRECT_URI): a tela deve
    // mostrar este endereco p/ cadastrar no app do cliente, e nao deduzir pelo
    // dominio acessado — senao troca de dominio confunde o cadastro.
    return NextResponse.json({ ok: true, projectName: project.name, redirectUri: blingRedirectUri(), ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
