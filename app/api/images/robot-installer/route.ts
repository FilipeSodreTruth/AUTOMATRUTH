import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { verifyToken } from "@/lib/auth-token";
import { imageSetOf } from "@/lib/image-sets";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Escapa pra dentro de aspas SIMPLES do shell (a unica forma que nao interpreta
// nada): fecha a aspa, poe um ' escapado, reabre.
function shellSingleQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// Nome de projeto que vai virar NOME DE ARQUIVO na Mesa: fora barra, dois-pontos
// e companhia. O acento fica (o launcher normaliza o slug interno).
function nomeSeguro(value: string) {
  return value.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 40);
}

// Serve o instalador do Mac como texto puro, pro `curl ... | bash` do
// LEIA-ME-MAC.txt. Substitui raw.githubusercontent.com, que da 404 em repo
// privado. Auth: token scope "robot" na query (middleware) - o token ja vai na
// linha de instalacao gerada por buildReadmeMac.
//
// O token diz QUAL PROJETO e, entao o instalador ja sai com AUTOMATRUTH_PERFIL
// preenchido e cria o atalho nomeado ("Robô de Fotos - Shop do Pijama.command").
// Sem isso o usuario tinha que duplicar e renomear o atalho na mao pra ter um
// robo por projeto - e a linha de instalacao ja carrega essa informacao.
export async function GET(request: NextRequest) {
  const sh = await readFile(join(process.cwd(), "scripts", "instalar-robo-mac.sh"), "utf8");

  let perfil = "";
  let furniture = false;
  try {
    const payload = await verifyToken(request.nextUrl.searchParams.get("token") || "");
    if (payload?.scope === "robot" && payload.projectId) {
      const project = await prisma.project.findUnique({
        where: { id: payload.projectId },
        select: { name: true, imageSet: true, owner: { select: { clientAccountId: true } } },
      });
      perfil = nomeSeguro(project?.name || "");
      furniture = Boolean(project?.owner && imageSetOf(project) === "moveis");
    }
  } catch {
    // Sem nome de projeto o instalador cai no atalho padrao - nunca falha por isto.
  }

  // Forma explicita de propósito: `: "${VAR:='x'}"` NAO funciona - dentro de
  // aspas duplas as aspas simples entram literais no valor e o atalho sai como
  // "Robô de Fotos - 'Shop do Pijama'.command" (pego pelo teste ponta a ponta).
  // O `if` so define quando o chamador nao passou nada, entao quem exporta
  // AUTOMATRUTH_PERFIL na mao continua mandando. Entra ANTES do `set -euo
  // pipefail` do script.
  const base = new URL(process.env.APP_BASE_URL || request.nextUrl.origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (local && perfil) perfil += " - TESTE LOCAL";
  const defaults = [
    ...(furniture ? ["export AUTOMATRUTH_REQUIRED_CODEX_EMAIL='contas.truthcommerce@gmail.com'"] : []),
    ...(perfil ? [`if [ -z "\${AUTOMATRUTH_PERFIL:-}" ]; then AUTOMATRUTH_PERFIL=${shellSingleQuote(perfil)}; fi`] : []),
    `if [ -z "\${AUTOMATRUTH_BASE_URL:-}" ]; then export AUTOMATRUTH_BASE_URL=${shellSingleQuote(base.origin)}; fi`,
    ...(local ? ['if [ -z "${AUTOMATRUTH_ROBO_DIR:-}" ]; then export AUTOMATRUTH_ROBO_DIR="$HOME/.automatruth-robo-local"; fi'] : []),
  ].join("\n");
  const corpo = sh.replace(/^(#!.*\n)/, (shebang) => `${shebang}${defaults}\n`);

  return new NextResponse(corpo, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
