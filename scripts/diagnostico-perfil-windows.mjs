// Prova hospedada (GitHub Actions windows-latest) do perfil do Codex do robo.
// Usa o Codex CLI REAL instalado pelo npm, com credencial FALSA (chave de API
// inventada, nunca login de ninguem). Nao gera imagem nem fala com conta real.
//
// 1. Reproduz o defeito antigo: copia do auth.json fica congelada quando o
//    login do perfil normal muda (gravado pelo proprio Codex).
// 2. Com symlink negado, isolateCodexHome usa o perfil normal (nao copia).
// 3. `codex exec` real no Windows imprime "session id" e grava a sessao
//    rollout-...-<id>.jsonl - e por ele que o robo separa PNG e uso.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexHomeMode, isolateCodexHome, parseCodexSessionId, resolveCodexBin, codexVersionOf, windowsCodexCandidates } from "./codex-image-lib.mjs";

const falhas = [];
const ok = (cond, msg) => { console.log(`${cond ? "OK  " : "FALHA"} ${msg}`); if (!cond) falhas.push(msg); };

function acharCodexExe() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  const prefix = spawnSync("npm", ["prefix", "-g"], { encoding: "utf8", shell: true }).stdout.trim();
  const pilha = [join(prefix, "node_modules", "@openai")];
  while (pilha.length) {
    const d = pilha.pop();
    let itens = [];
    try { itens = readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const i of itens) {
      const p = join(d, i.name);
      if (i.isDirectory()) pilha.push(p);
      else if (i.name.toLowerCase() === "codex.exe") return p;
    }
  }
  throw new Error("codex.exe nao encontrado no pacote npm");
}

const codexBin = acharCodexExe();
const versao = spawnSync(codexBin, ["--version"], { encoding: "utf8" }).stdout.trim();
console.log("Codex:", codexBin, versao);

const raiz = mkdtempSync(join(tmpdir(), "perfil-robo-"));
const perfilNormal = join(raiz, "perfil-normal");
mkdirSync(perfilNormal, { recursive: true });
const loginApiKey = (home, chave) => spawnSync(codexBin, ["login", "--with-api-key"], {
  input: chave + "\n", encoding: "utf8", env: { ...process.env, CODEX_HOME: home },
});

// Symlink neste runner? (Operador comum: Windows sem modo desenvolvedor = negado.)
try { symlinkSync(join(raiz, "x"), join(raiz, "link-teste")); console.log("Symlink neste runner: permitido"); }
catch (e) { console.log("Symlink neste runner: negado", e.code); }

// 1. Defeito antigo com gravacao real do Codex.
let r = loginApiKey(perfilNormal, "sk-falso-conta-antiga");
ok(r.status === 0 && existsSync(join(perfilNormal, "auth.json")), "codex login grava auth.json no perfil normal");
const copiaAntiga = join(raiz, "isolado-antigo");
mkdirSync(copiaAntiga);
copyFileSync(join(perfilNormal, "auth.json"), join(copiaAntiga, "auth.json")); // o que a versao antiga fazia
r = loginApiKey(perfilNormal, "sk-falso-conta-nova");
const normalAgora = readFileSync(join(perfilNormal, "auth.json"), "utf8");
const copiaAgora = readFileSync(join(copiaAntiga, "auth.json"), "utf8");
ok(normalAgora.includes("conta-nova") && copiaAgora.includes("conta-antiga"),
  "reproduz o defeito antigo: depois do novo login, a copia continua na conta antiga");

// 2. Correcao: sem symlink, o robo usa o perfil normal.
process.env.CODEX_HOME = perfilNormal;
const home = isolateCodexHome("token-diagnostico-windows", {
  criarSymlink: () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); },
});
ok(home === perfilNormal && codexHomeMode() === "compartilhado", "symlink negado: robo usa o perfil normal");
ok(readFileSync(join(home, "auth.json"), "utf8").includes("conta-nova"), "robo enxerga o login atual");

// 3. session id do codex exec real e arquivo da sessao com o mesmo id.
const work = mkdtempSync(join(tmpdir(), "codex-img-"));
const exec = spawnSync(codexBin, ["exec", "--skip-git-repo-check", "-c", 'model="gpt-6.1-terra"', "diga oi"], {
  input: "", encoding: "utf8", cwd: work, timeout: 150_000, env: { ...process.env, CODEX_HOME: home },
});
const saida = String(exec.stdout || "") + "\n" + String(exec.stderr || "");
console.log(saida.split("\n").filter((l) => /^(OpenAI Codex|model:|session id:)/.test(l)).join("\n"));
const sessionId = parseCodexSessionId(saida);
ok(Boolean(sessionId), "codex exec no Windows imprime session id");
const rollouts = [];
(function walk(d) {
  let itens = [];
  try { itens = readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const i of itens) i.isDirectory() ? walk(join(d, i.name)) : rollouts.push(i.name);
})(join(home, "sessions"));
ok(Boolean(sessionId) && rollouts.some((n) => n.endsWith(`${sessionId}.jsonl`)), "sessao gravada com o mesmo id (rollout-...-<id>.jsonl)");

// 4. Dois Codex no PC (caso do operador em 2026-12-03): um ANTIGO na frente
// do PATH. O robo tem que escolher o mais novo. O workflow instala o antigo
// em CODEX_ANTIGO_DIR; fora do CI este passo e pulado.
if (process.env.CODEX_ANTIGO_DIR) {
  const antigoDir = process.env.CODEX_ANTIGO_DIR;
  process.env.PATH = antigoDir + ";" + process.env.PATH;
  delete process.env.CODEX_BIN;
  const candidatos = windowsCodexCandidates();
  console.log("Candidatos:", candidatos.join(" | "));
  ok(candidatos.some((c) => c.toLowerCase().startsWith(antigoDir.toLowerCase())), "o Codex antigo e encontrado (teste e real)");
  const escolhido = resolveCodexBin();
  const versao = codexVersionOf(escolhido);
  console.log("Codex escolhido com antigo na frente do PATH:", escolhido, versao);
  ok(!escolhido.toLowerCase().startsWith(antigoDir.toLowerCase()), "robo nao usa o Codex antigo que vem primeiro no PATH");
  ok(/0\.172\./.test(versao || ""), "robo usa o Codex 0.172");
}

rmSync(raiz, { recursive: true, force: true });
if (falhas.length) { console.error(`${falhas.length} falha(s)`); process.exit(1); }
console.log("Diagnostico do perfil no Windows: tudo ok");
