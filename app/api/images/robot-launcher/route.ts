import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import { signToken } from "@/lib/auth-token";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";
import { ROBOT_RUNTIME_FILES, buildLauncherCmd, buildLauncherMac, buildStartupCmd, buildReadme, buildReadmeMac } from "@/lib/robot-launcher";

export const dynamic = "force-dynamic";

// Token do robo: 90 dias (baixar de novo o pacote renova). Mesmo alcance baixo do
// /robot-token (so lista pendentes e sobe imagem de UM projeto).
const ROBOT_TOKEN_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

function safeName(name: string) {
  return (
    (name || "projeto")
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "projeto"
  );
}

// Entrega um .zip PRONTO com o robo de fotos (scripts + iniciar.cmd com a URL e o
// token ja embutidos). O operador baixa, extrai e da duplo-clique - sem terminal,
// sem git, sem copiar token. Gera so as fotograficas 1/4 (Codex, sem custo).
export async function GET(request?: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  // Conta cliente: as 4 fotos saem do worker pago no servidor.
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Contas cliente não usam o robô de fotos." }, { status: 403 });
  }

  const project = await getCurrentProject(user);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de baixar o robo." }, { status: 400 });
  }

  const token = await signToken({
    scope: "robot",
    sub: user.id,
    projectId: project.id,
    exp: Math.floor(Date.now() / 1000) + ROBOT_TOKEN_MAX_AGE_SECONDS,
  });
  const baseUrl = (process.env.APP_BASE_URL || (request && new URL(request.url).origin) || "").replace(/\/+$/, "");

  const zip = new JSZip();
  // Os scripts vivem no repo, que e copiado inteiro pra imagem (Dockerfile COPY /app),
  // entao process.cwd()/scripts existe em runtime.
  const scriptsDir = join(process.cwd(), "scripts");
  for (const file of ROBOT_RUNTIME_FILES) {
    zip.file(`scripts/${file}`, await readFile(join(scriptsDir, file)));
  }
  zip.file("iniciar.cmd", buildLauncherCmd({ baseUrl, token }));
  zip.file("iniciar.command", buildLauncherMac({ baseUrl, token }), { unixPermissions: 0o100755 });
  zip.file("iniciar-com-o-windows.cmd", buildStartupCmd());
  zip.file("LEIA-ME.txt", buildReadme({ projectName: project.name, imageSet: project.imageSet }));
  zip.file("LEIA-ME-MAC.txt", buildReadmeMac({ projectName: project.name, token, baseUrl, imageSet: project.imageSet }));

  const buffer = await zip.generateAsync({ type: "nodebuffer", platform: "UNIX" });
  const filename = `robo-fotos-${safeName(project.name)}.zip`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
