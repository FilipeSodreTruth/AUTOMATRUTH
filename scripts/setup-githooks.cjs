#!/usr/bin/env node
// Instala os git hooks do repo (.githooks/) via core.hooksPath.
// Roda sozinho no `npm install` (script "prepare" do package.json).
// Silencioso e inofensivo fora de um clone git (ex.: build Docker no EasyPanel).
const { execSync } = require("child_process");
try {
  execSync("git rev-parse --is-inside-work-tree", { stdio: "ignore" });
  execSync("git config core.hooksPath .githooks", { stdio: "ignore" });
  console.log("[githooks] core.hooksPath configurado para .githooks");
} catch {
  // sem git (CI/Docker): ok, nada a fazer
}
