import { NextResponse } from "next/server";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Status do Bling do PROJETO ATUAL (cadastrado / conectado).
export async function GET() {
  try {
    const user = await getSessionUser();
    const project = user ? await getCurrentProject(user) : null;
    if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
    const status = await getBlingConnectionStatus(project.id);
    return NextResponse.json({ ok: true, projectName: project.name, ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
