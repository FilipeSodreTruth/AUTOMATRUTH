import { NextResponse } from "next/server";
import { signToken } from "@/lib/auth-token";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// Vida do token do robo de imagens: 90 dias (o modo vigia roda continuamente; o
// token e de baixo alcance - so lista pendentes e sobe imagem, de um unico projeto).
const ROBOT_TOKEN_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

// Gera o token que o robo de imagens (rodando no PC do cliente) usa para
// listar pendentes e devolver as imagens. Amarrado ao usuario + projeto aberto.
// Esta rota exige sessao valida (via middleware).
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  // Conta cliente: as 4 fotos saem do worker pago no servidor.
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Contas cliente não usam o robô de fotos." }, { status: 403 });
  }

  const project = await getCurrentProject(user);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de gerar o token do robo." }, { status: 400 });
  }

  const token = await signToken({
    scope: "robot",
    sub: user.id,
    projectId: project.id,
    exp: Math.floor(Date.now() / 1000) + ROBOT_TOKEN_MAX_AGE_SECONDS
  });

  const baseUrl = process.env.APP_BASE_URL || "";
  return NextResponse.json({
    ok: true,
    token,
    projectId: project.id,
    projectName: project.name,
    baseUrl,
    pendingUrl: `${baseUrl}/api/images/pending?token=${token}`,
    uploadUrl: `${baseUrl}/api/images/upload?token=${token}`
  });
}
