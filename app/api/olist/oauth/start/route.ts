import { NextResponse } from "next/server";
import { signToken } from "@/lib/auth-token";
import { canManageErpConnection } from "@/lib/erp-connection-access";
import { buildOlistAuthorizationUrl, getOlistCredentials } from "@/lib/olist-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const requestedId = new URL(request.url).searchParams.get("projectId");
  const project = await resolveAccessibleProject(user, requestedId);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de conectar o Olist." }, { status: 400 });
  }
  if (!canManageErpConnection({ role: user.role, isProjectOwner: project.ownerId === user.id })) {
    return NextResponse.json(
      { ok: false, error: "Sem permissao para gerenciar a conexao Olist deste projeto." },
      { status: 403 }
    );
  }
  let clientId: string;
  try {
    ({ clientId } = await getOlistCredentials(project.id));
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "App Olist nao configurado." }, { status: 400 });
  }
  // state ASSINADO (HMAC + expiracao de 10min): o callback e publico, entao um
  // state forjado com projectId arbitrario gravaria tokens em projeto alheio.
  const state = await signToken({ scope: "oauth_state", projectId: project.id, exp: Math.floor(Date.now() / 1000) + 600 });
  return NextResponse.redirect(buildOlistAuthorizationUrl(clientId, state));
}
