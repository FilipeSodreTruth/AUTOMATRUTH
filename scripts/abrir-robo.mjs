import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const arg = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const cache = resolve(".atualizacoes");
let directory = resolve("scripts");
console.log("\n========================================================");
console.log("ATUALIZAÇÃO AUTOMÁTICA A CADA ABERTURA");
console.log("Feche e abra o robô para atualizar. Basta baixar o ZIP uma vez.");
console.log("========================================================\n");
let stage;
try {
  mkdirSync(cache, { recursive: true });
  const pointer = join(cache, "atual.txt");
  if (existsSync(pointer)) {
    const version = readFileSync(pointer, "utf8");
    if (/^[a-f0-9]{64}$/.test(version) && existsSync(join(cache, version, "codex-image-robot.mjs"))) directory = join(cache, version);
  }
  const url = new URL("/api/images/robot-scripts", arg("--base-url") || process.env.ROBOT_BASE_URL);
  url.searchParams.set("formato", "json");
  url.searchParams.set("token", arg("--token") || process.env.ROBOT_TOKEN);
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw Error("HTTP " + response.status);
  const { files, version } = await response.json();
  if (!files?.["codex-image-robot.mjs"] || createHash("sha256").update(JSON.stringify(files)).digest("hex") !== version) throw Error("Pacote inválido");
  const target = join(cache, version);
  if (!existsSync(target)) {
    stage = mkdtempSync(join(cache, "download-"));
    for (const [name, content] of Object.entries(files)) {
      if (!/^[\w-]+\.(mjs|md)$/.test(name) || typeof content !== "string") throw Error("Arquivo inválido");
      writeFileSync(join(stage, name), content);
    }
    try { renameSync(stage, target); } catch (error) { if (!existsSync(target)) throw error; }
  }
  const temp = join(cache, "atual-" + process.pid);
  writeFileSync(temp, version);
  renameSync(temp, pointer);
  directory = target;
  console.log("Versão conferida no AutoMaTruth:", version.slice(0, 12));
} catch (error) {
  console.warn("Atualização indisponível. Abrindo a versão local.", error.message);
} finally {
  if (stage) rmSync(stage, { recursive: true, force: true });
}
const result = spawnSync(process.execPath, [join(directory, "codex-image-robot.mjs"), ...args], { stdio: "inherit" });
process.exitCode = result.status ?? 1;
