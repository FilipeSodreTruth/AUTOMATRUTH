import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import { ROBOT_RUNTIME_FILES } from "@/lib/robot-launcher";

export const dynamic = "force-dynamic";

// Pacote de auto-atualizacao do robo de fotos: os scripts que o app TEM AGORA
// (scripts/ vem junto na imagem Docker, igual ao /robot-launcher). O launcher do
// Mac baixa isso a cada duplo-clique. Antes vinha de codeload.github.com, que da
// 404 desde que o repo virou privado - o launcher caia no fallback silencioso e
// rodava prompt velho pra sempre. Auth: token scope "robot" (middleware).
// Zip (nao tar.gz) porque JSZip ja e dependencia; o mac extrai com `unzip`.
export async function GET() {
  const scriptsDir = join(process.cwd(), "scripts");
  const zip = new JSZip();
  // Prefixo de 1 nivel: o launcher/instalador acham a pasta com
  // `find -mindepth 2 -maxdepth 2 -type d -name scripts` (mesmo layout do tarball).
  for (const file of [...ROBOT_RUNTIME_FILES, "robo-fotos-launcher.command"]) {
    zip.file(`automatruth/scripts/${file}`, await readFile(join(scriptsDir, file)));
  }
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: { "content-type": "application/zip", "cache-control": "no-store" },
  });
}
