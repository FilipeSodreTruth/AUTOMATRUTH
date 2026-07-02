import { NextResponse } from "next/server";
import { buildBlingAuthorizationUrl, getBlingCredentials } from "@/lib/bling-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const requestedId = new URL(request.url).searchParams.get("projectId");
  const project = await resolveAccessibleProject(user, requestedId);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de conectar o Bling." }, { status: 400 });
  }
  let clientId: string;
  try {
    ({ clientId } = await getBlingCredentials(project.id));
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "App Bling nao configurado." }, { status: 400 });
  }
  return NextResponse.redirect(buildBlingAuthorizationUrl(clientId, project.id));
}
