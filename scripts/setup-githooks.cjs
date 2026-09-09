#!/usr/bin/env node
// Instala os git hooks do repo (.githooks/) via core.hooksPath.
// Roda sozinho no `npm install` (script "prepare" do package.json).
// Silencioso e inofensivo fora de um clone git (ex.: build Docker no EasyPanel).
const { execSync } = require("child_process");
const { chmodSync, readdirSync, statSync } = require("fs");
const { join } = require("path");

// Apontar o core.hooksPath nao basta: hook SEM bit de execucao o git ignora em
// silencio (avisa "hook was ignored because it's not set as executable" e segue).
// Foi o que aconteceu ate 2026-09-09 - o pre-push estava gravado como 100644 e
// portanto NUNCA rodou em maquina nenhuma, deixando a main desprotegida desde
// que foi criado. O modo no git ja foi corrigido, mas repor o bit aqui cobre
// checkout que o perca (zip, Windows, core.fileMode=false).
function tornarExecutaveis(dir) {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (!statSync(caminho).isFile()) continue;
    // 0o755: dono escreve, todos leem e executam.
    chmodSync(caminho, 0o755);
  }
}

try {
  execSync("git rev-parse --is-inside-work-tree", { stdio: "ignore" });
  execSync("git config core.hooksPath .githooks", { stdio: "ignore" });
  try {
    tornarExecutaveis(join(__dirname, "..", ".githooks"));
  } catch {
    // Windows sem suporte a chmod, pasta ausente: o git usa o modo do indice
  }
  console.log("[githooks] core.hooksPath configurado para .githooks");
} catch {
  // sem git (CI/Docker): ok, nada a fazer
}
