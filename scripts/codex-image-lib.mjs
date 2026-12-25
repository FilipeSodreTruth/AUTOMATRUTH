// Execucao no Codex (image_gen). Os PROMPTS moram em image-prompt.mjs (fonte unica,
// usada tambem pelo worker de servidor). Re-exportados aqui para compatibilidade.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, statSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
export { IMAGE_SET, imageSetFor, buildPrompt, buildReferenceStylePrompt, buildIdeaPhotoPrompt, commonRules, FIDELITY, FORBIDDEN_COPY, BRAND_STYLE, CATEGORY_AMBIANCE } from "./image-prompt.mjs";

// INCIDENTE 2026-08-31: o Codex salva todo PNG em ~/.codex/generated_images, um
// diretorio GLOBAL da maquina, e runCodexImage pegava "o mais recente". Com mais
// de um robo rodando no mesmo PC (um por projeto), um robo levava o PNG do outro:
// a foto de uma BUCHA ESTABILIZADORA (Mecanica Forte) foi salva como foto
// principal de um Short Doll infantil (Shop do Pijama) - mesmo sha256, provado.
// 11 pares de produtos de clientes diferentes contaminados em um unico dia.
//
// Aqui cada robo passa a ter o SEU proprio CODEX_HOME, entao nao existe mais
// diretorio compartilhado pra colidir. O auth.json vai por SYMLINK para o
// arquivo real (nao copia): o Codex rotaciona o refresh token nele, e uma copia
// por pasta faria um robo invalidar o login dos outros.
//
// INCIDENTE 2026-11/12 (Windows, HTTP 400 model_not_in_accessible_catalog): no
// Windows sem modo desenvolvedor o symlink falha e a versao antiga COPIAVA o
// auth.json uma unica vez - e nunca mais sincronizava (existsSync(destino)). O
// robo ficava preso na conta/workspace do primeiro uso (o proprio Codex renova o
// token dentro da copia, entao o login "funciona", mas na conta antiga) enquanto
// o Codex interativo usava o login atual. Copia nao tem conserto: o Codex 0.172
// grava auth.json por arquivo temporario + rename (resolve symlink, mas recusa
// hard link) e rotaciona o refresh token - duas copias se revogam ("refresh
// token was revoked"). Por isso: so isola quando o auth.json e SYMLINK. Sem
// symlink, o robo usa o perfil normal do operador (mesmo login do interativo)
// e acha o PNG dele pelo "session id" da execucao (generated_images/<sessao>/).
let modoPerfil = "isolado";
export function codexHomeMode() { return modoPerfil; }

function apontaPara(destino, origem) {
  try { return lstatSync(destino).isSymbolicLink() && resolve(dirname(destino), readlinkSync(destino)) === resolve(origem); }
  catch { return false; }
}

export function isolateCodexHome(seed, { criarSymlink = symlinkSync } = {}) {
  const real = process.env.CODEX_HOME || join(homedir(), ".codex");
  const marca = createHash("sha256").update(String(seed || "default")).digest("hex").slice(0, 10);
  const isolado = join(homedir(), `.codex-automatruth-${marca}`);
  const authOrigem = join(real, "auth.json");
  const authDestino = join(isolado, "auth.json");
  // Sem auth.json no perfil normal (sem login, ou credencial no cofre do sistema,
  // que e chaveado pelo caminho do CODEX_HOME) nao ha o que compartilhar.
  let compartilhaLogin = false;
  if (existsSync(authOrigem)) {
    mkdirSync(join(isolado, "generated_images"), { recursive: true });
    if (apontaPara(authDestino, authOrigem)) compartilhaLogin = true;
    else if (!existsSync(authDestino) && !isSymlinkQuebrado(authDestino)) {
      try { criarSymlink(authOrigem, authDestino); compartilhaLogin = true; } catch { /* Windows sem permissao */ }
    }
    // auth.json COPIA (versao antiga no Windows) fica onde esta, sem uso: nao
    // apagamos nada do PC do operador.
  }
  if (!compartilhaLogin) {
    modoPerfil = "compartilhado";
    process.env.CODEX_HOME = real;
    return real;
  }
  const cfgOrigem = join(real, "config.toml");
  const cfgDestino = join(isolado, "config.toml");
  if (existsSync(cfgOrigem) && !existsSync(cfgDestino) && !isSymlinkQuebrado(cfgDestino)) {
    try { criarSymlink(cfgOrigem, cfgDestino); } catch { /* segue com o padrao do Codex */ }
  }
  modoPerfil = "isolado";
  process.env.CODEX_HOME = isolado;
  return isolado;
}

function isSymlinkQuebrado(p) {
  try { return lstatSync(p).isSymbolicLink() && !existsSync(p); } catch { return false; }
}

// O Codex imprime "session id: <uuid>" no cabecalho do `codex exec` e salva o PNG
// em generated_images/<session id>/<call>.png e a sessao em rollout-...-<id>.jsonl.
export function parseCodexSessionId(output) {
  const m = /session id:\s*([0-9a-f][0-9a-f-]{7,})/i.exec(String(output || ""));
  return m ? m[1].toLowerCase() : null;
}

// Identidade REAL da conta ChatGPT logada no Codex (nao o usuario do APP, que e
// so quem gerou o token do robo). Achado 2026-09-03: tentamos deduzir contas
// compartilhadas por coincidencia de resetsAt entre pessoas - o dono confirmou
// que deu resultado ERRADO (agrupou gente que nao compartilha login e deixou de
// agrupar quem compartilha). O CLI ja grava a identidade de verdade em
// auth.json: tokens.id_token e um JWT OIDC com a claim "email" da conta.
// So DECODIFICAMOS localmente (nao validamos assinatura - nao e checagem de
// seguranca, e leitura de um arquivo que o proprio Codex escreveu na maquina).
// isolateCodexHome so isola quando o auth.json e symlink pro real (senao usa o
// perfil normal), entao isto le sempre o login atual do operador.
export function readCodexAccountIdentity() {
  try {
    const home = process.env.CODEX_HOME || join(homedir(), ".codex");
    const raw = JSON.parse(readFileSync(join(home, "auth.json"), "utf8"));
    const idToken = raw?.tokens?.id_token;
    if (!idToken || typeof idToken !== "string") return null;
    const payloadB64 = idToken.split(".")[1];
    if (!payloadB64) return null;
    const claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    const email = typeof claims?.email === "string" ? claims.email.trim().toLowerCase() : null;
    if (!email) return null;
    return { email };
  } catch {
    return null; // sem auth.json, formato inesperado, etc - o chamador degrada
  }
}

// Diretorios onde o Codex costuma salvar imagens geradas.
export function generatedImageDirs() {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  return [join(home, "generated_images"), home];
}

export function listPngs(dir, sinceMs, acc = []) {
  if (!existsSync(dir)) return acc;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = join(dir, e.name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (e.isDirectory()) {
      if (dir.includes("generated_images") || e.name === "generated_images") listPngs(p, sinceMs, acc);
    } else if (/\.png$/i.test(e.name) && st.mtimeMs >= sinceMs) {
      acc.push({ path: p, mtimeMs: st.mtimeMs });
    }
  }
  return acc;
}

// Acima disso numa unica imagem so pode ser sessao errada (ex.: uma sessao
// interativa do Codex aberta na mesma janela) - descartamos em vez de gravar lixo.
const TOKENS_SANIDADE_MAX = 10_000_000;

// Le a sessao do Codex CRIADA por esta geracao e extrai os tokens gastos e o
// estado dos limites de taxa. Cada `codex exec` cria sua propria sessao (arquivo
// novo), entao filtramos por birthtime (criacao), NAO mtime (modificacao): uma
// sessao interativa antiga que por coincidencia recebe uma resposta na mesma
// janela de tempo teria mtime recente mas birthtime antigo, e não deve ser
// confundida com a sessao desta imagem (bug real ja visto: token_count de uma
// sessao interativa de dezenas/centenas de milhoes sendo creditado a 1 imagem).
export function latestSessionUsage(sinceMs, sessionId = null) {
  const dir = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions");
  if (!existsSync(dir)) return null;
  let newest = null;
  (function walk(d) {
    let entries = [];
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".jsonl")) {
        try {
          const st = statSync(p);
          const criada = st.birthtimeMs || st.mtimeMs;
          // Com o id da sessao, so o arquivo dela - no perfil compartilhado o
          // operador pode ter uma sessao interativa criada na mesma janela.
          if (sessionId && !e.name.endsWith(`${sessionId}.jsonl`)) continue;
          if (criada >= sinceMs && (!newest || criada > newest.criada)) newest = { p, criada };
        } catch { /* ignora */ }
      }
    }
  })(dir);
  if (!newest) return null;

  let usage = null;
  let rate = null;
  try {
    for (const line of readFileSync(newest.p, "utf8").split("\n")) {
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev?.payload?.type === "token_count" && ev.payload.info?.total_token_usage) {
        usage = ev.payload.info.total_token_usage;
        if (ev.payload.rate_limits) rate = ev.payload.rate_limits;
      }
    }
  } catch { /* ignora */ }
  if (!usage) return null;
  // Sanidade: mesmo com o filtro de birthtime acima, nao confiamos cegamente -
  // um total implausivel pra 1 imagem vira null (o chamador trata como "sem dado
  // de tokens") em vez de poluir ProductImage/PaidImageLog com lixo.
  if ((usage.total_tokens || 0) > TOKENS_SANIDADE_MAX) return null;
  return {
    tokens: {
      total: usage.total_tokens || 0,
      input: usage.input_tokens || 0,
      output: usage.output_tokens || 0,
    },
    rateLimits: rate,
  };
}

// Resolve o binario do Codex. No Windows o `spawnSync("codex")` falha com ENOENT
// porque o instalador via npm cria um `codex.cmd` (shim) e o Node nao executa .cmd
// sem shell. O instalador NATIVO cria um `codex.exe`, que o spawn roda direto. Por
// isso procuramos o codex.exe no PATH (e nos locais comuns de instalacao). Defina
// CODEX_BIN para apontar manualmente se preferir.
// INCIDENTE 2026-12-03: no Windows do operador havia DOIS Codex instalados. O
// robo pegava o primeiro achado (codex-cli 0.154 / 0.146) enquanto o terminal
// usava o 0.172. O antigo nao conhece o gpt-6.1-terra e o servidor responde
// HTTP 400 model_not_in_accessible_catalog - 409 tentativas, 0 fotos. Agora
// juntamos TODOS os candidatos e usamos o de versao mais nova.
export const CODEX_MIN_VERSION = "0.172.0";

export function parseCodexVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareCodexVersions(a, b) {
  const x = parseCodexVersion(a), y = parseCodexVersion(b);
  if (!x && !y) return 0;
  if (!x) return -1;
  if (!y) return 1;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export function windowsCodexCandidates(env = process.env, exists = existsSync, readdir = readdirSync) {
  const achados = [];
  const add = (p) => { if (p && !achados.includes(p)) achados.push(p); };
  const dirs = [
    ...((env.PATH || "").split(delimiter).filter(Boolean)),
    join(homedir(), ".codex", "bin"),
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs", "codex") : "",
    env.APPDATA ? join(env.APPDATA, "npm") : "",
  ].filter(Boolean);
  for (const d of dirs) {
    const exe = join(d, "codex.exe");
    try { if (exists(exe)) add(exe); } catch { /* ignora */ }
    const npmEntry = join(d, "node_modules", "@openai", "codex", "bin", "codex.js");
    try { if (exists(join(d, "codex.cmd")) && exists(npmEntry)) add(npmEntry); } catch { /* ignora */ }
  }
  // Binario NATIVO aninhado do pacote npm:
  //   <npm-global>/node_modules/@openai/codex/node_modules/@openai/codex-win32-*/vendor/<arch>/bin/codex.exe
  const npmGlobals = [
    env.APPDATA ? join(env.APPDATA, "npm") : "",
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "npm") : "",
    join(homedir(), "AppData", "Roaming", "npm"),
  ].filter(Boolean);
  for (const g of npmGlobals) {
    const platDir = join(g, "node_modules", "@openai", "codex", "node_modules", "@openai");
    let pkgs = [];
    try { pkgs = readdir(platDir, { withFileTypes: true }); } catch { continue; }
    for (const p of pkgs) {
      if (!p.isDirectory() || !p.name.startsWith("codex-win32-")) continue;
      const vendorDir = join(platDir, p.name, "vendor");
      let archs = [];
      try { archs = readdir(vendorDir, { withFileTypes: true }); } catch { continue; }
      for (const a of archs) {
        const exe = join(vendorDir, a.name, "bin", "codex.exe");
        try { if (exists(exe)) add(exe); } catch { /* ignora */ }
      }
    }
  }
  return achados;
}

export function codexVersionOf(bin) {
  try {
    const inv = codexInvocation(bin, ["--version"]);
    const r = spawnSync(inv.command, inv.args, { encoding: "utf8", timeout: 8000, windowsHide: true });
    return parseCodexVersion(r.stdout) ? r.stdout.trim() : null;
  } catch { return null; }
}

// Escolhe o candidato de versao mais NOVA (empate: o primeiro, ordem do PATH).
export function pickNewestCodex(candidatos, versionOf = codexVersionOf) {
  let melhor = null;
  const vistos = [];
  for (const bin of candidatos) {
    const versao = versionOf(bin);
    vistos.push({ bin, versao });
    if (versao && (!melhor || compareCodexVersions(versao, melhor.versao) > 0)) melhor = { bin, versao };
  }
  return { melhor, vistos };
}

let codexBinCache;
export function resolveCodexBin() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  if (process.platform !== "win32") return "codex";
  if (codexBinCache) return codexBinCache;
  const candidatos = windowsCodexCandidates();
  const { melhor } = pickNewestCodex(candidatos);
  codexBinCache = melhor?.bin || candidatos[0] || "codex"; // "codex": pode dar ENOENT -> mensagem orienta CODEX_BIN
  return codexBinCache;
}

// Roda o Codex para gerar UMA imagem e devolve o caminho do PNG mais novo + uso.
// O prompt vai pelo stdin (a flag --image e variadica e engoliria o prompt).
//
// Reasoning: default MEDIUM (era "high" ate 2026-09-03). Medido em producao:
// ~53 mil tokens por imagem em "high", e o robo sozinho quase fechou a janela
// SEMANAL da assinatura de um operador num unico dia (233 imagens = 5% da
// semana, extrapola pra ~4600 imagens/semana pra estourar 100%). "high" continua
// disponivel via CODEX_REASONING=high pra quem notar erro de fidelidade (pino/
// rosca invertidos, produto flutuando) e preferir gastar mais janela por qualidade.
//
// Chamadores podem escolher o condutor por conjunto; o padrão geral legado
// continua Terra. CODEX_MODEL mantém o override explícito do operador.
export function codexInvocation(bin, args) {
  return process.platform === "win32" && /\.js$/i.test(bin)
    ? { command: process.execPath, args: [bin, ...args] }
    : { command: bin, args };
}

function prepareCodexImage({
  images,
  prompt,
  model = process.env.CODEX_MODEL || "gpt-6.1-terra",
  codexBin = resolveCodexBin(),
  codexExtra = [
    "--dangerously-bypass-approvals-and-sandbox",
    "-c", `model="${model}"`,
    "-c", `model_reasoning_effort="${process.env.CODEX_REASONING || "medium"}"`,
    "-c", 'model_reasoning_summary="none"',
  ],
} = {}) {
  const startMs = Date.now() - 2000; // margem
  // Foto do diretorio ANTES de gerar. O PNG desta geracao e o que NAO estava
  // aqui - identidade, nao "o mais recente" (ver isolateCodexHome: foi o "mais
  // recente" que trocou imagem entre clientes em 2026-08-31). Com o CODEX_HOME
  // isolado isto quase nunca desempata nada; e a rede de seguranca pra quando
  // sobra algo na pasta (sessao interativa do operador, robo duplicado).
  const antes = new Set();
  for (const dir of generatedImageDirs()) for (const f of listPngs(dir, 0)) antes.add(f.path);
  // Resolve as fotos pra caminho ABSOLUTO (vamos rodar o Codex em outra pasta).
  const absImages = images.map((p) => resolve(p));
  // Roda numa PASTA TEMPORARIA VAZIA: sem isso, o Codex roda dentro do repo,
  // carrega o contexto do projeto (AGENTS.md, arquivos) e fica explorando/rodando
  // shell - o que estourava a ENTRADA de tokens (~122k por imagem). Numa pasta
  // vazia ele so gera a imagem. O PNG e salvo em ~/.codex/generated_images.
  const workDir = mkdtempSync(join(tmpdir(), "codex-img-"));
  // Captura o stdout (pipe) para detectar RECUSA DE SEGURANCA da OpenAI (produtos
  // com personagem/marca licenciada - Harry Potter, Disney, etc. - sao bloqueados).
  // Ainda imprimimos o output, so que ao final (spawnSync ja bloqueia ate terminar).
  // stderr tambem em PIPE: o erro de SESSAO REVOGADA (token_revoked etc.) sai nele.
  const invocation = codexInvocation(codexBin, ["exec", ...codexExtra, "--image", ...absImages]);
  return { codexBin: invocation.command, args: invocation.args, entry: codexBin, workDir, prompt, startMs, antes };
}

export function runCodexImage(options) {
  const job = prepareCodexImage(options);
  const res = spawnSync(job.codexBin, job.args, {
    input: job.prompt, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8", cwd: job.workDir,
  });
  return collectCodexImage(job, res);
}

// A versão assíncrona permite consultar o cancelamento enquanto o Codex gera.
// Mata o grupo de processos, incluindo o binário nativo iniciado pelo launcher.
export function runCodexProcess(command, args, { input = "", cwd, signal } = {}) {
  if (signal?.aborted) return Promise.resolve({ cancelled: true });
  return new Promise(resolveResult => {
    let stdout = "", stderr = "", error, forceKill;
    const child = spawn(command, args, { cwd, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"] });
    child.stdout.on("data", data => { stdout += data; });
    child.stderr.on("data", data => { stderr += data; });
    const stop = () => {
      if (!child.pid) return;
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } else {
        try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
        forceKill = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 1500);
        forceKill.unref();
      }
    };
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    child.on("error", failure => { error = failure; });
    child.stdin.on("error", () => {}); // EPIPE ao cancelar antes de terminar o prompt.
    child.stdin.end(input);
    child.on("close", status => {
      clearTimeout(forceKill);
      signal?.removeEventListener("abort", stop);
      resolveResult({ stdout, stderr, error, status, cancelled: signal?.aborted ?? false });
    });
  });
}

export async function runCodexImageAsync(options, { signal } = {}) {
  if (signal?.aborted) return { ok: false, cancelled: true, error: "Geração cancelada pelo operador." };
  const job = prepareCodexImage(options);
  const res = await runCodexProcess(job.codexBin, job.args, { input: job.prompt, cwd: job.workDir, signal });
  if (res.cancelled) {
    const sessionId = parseCodexSessionId(String(res.stdout || "") + "\n" + String(res.stderr || ""));
    return { ok: false, cancelled: true, error: "Geração cancelada pelo operador.", usage: latestSessionUsage(job.startMs, sessionId) };
  }
  return collectCodexImage(job, res);
}

// Linhas de ERRO da saida do Codex (sem o prompt, que vem no meio da saida),
// para o robo mandar ao app junto com a falha - o resumo em pt-BR perde o
// status HTTP, code e subreason que diagnosticam o problema.
export function codexErrorLines(output, max = 15) {
  return String(output || "").split(/\r?\n/)
    .filter((l) => /error|erro|status|http|fail|falh|denied|unauthori|forbidden|refused|exceeded|limit|warning|not found|subreason/i.test(l))
    .slice(-max).map((l) => l.slice(0, 400)).join("\n");
}

function collectCodexImage(job, res) {
  const out = collectCodexImageInner(job, res);
  if (!out.ok) out.detail = codexErrorLines(String(res.stdout || "") + "\n" + String(res.stderr || "") + (res.error ? "\n" + res.error.message : ""));
  return out;
}

function collectCodexImageInner({ codexBin, entry, startMs, antes }, res) {
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  const combined = String(res.stdout || "") + "\n" + String(res.stderr || "");
  const sessionId = parseCodexSessionId(combined);
  if (res.error) {
    const isEnoent = res.error.code === "ENOENT";
    const hint = isEnoent && process.platform === "win32"
      ? ` (nao achei o executavel "${codexBin}" — no Windows aponte CODEX_BIN para o codex.exe nativo, ex.: set CODEX_BIN=C:\\Users\\voce\\.codex\\bin\\codex.exe)`
      : "";
    return { ok: false, error: res.error.message + hint, usage: latestSessionUsage(startMs, sessionId) };
  }

  // Mesmo quando o Codex nao entrega PNG, a sessao pode ter consumido cota.
  // O robo registra essa execucao separadamente do upload da imagem.
  const usage = latestSessionUsage(startMs, sessionId);

  if (/"subreason"\s*:\s*"model_not_in_accessible_catalog"/.test(combined)) {
    const invocation = codexInvocation(entry, ["--version"]);
    const version = spawnSync(invocation.command, invocation.args, { encoding: "utf8", timeout: 5000 });
    console.error("Executável do robô:", entry, "Versão:", version.stdout?.trim() || "indisponível", "Perfil do Codex:", codexHomeMode(), process.env.CODEX_HOME || "");
    const antigo = version.stdout && compareCodexVersions(version.stdout, CODEX_MIN_VERSION) < 0;
    return {
      ok: false, modelUnavailable: true, codexOutdated: Boolean(antigo), usage,
      error: antigo
        ? `O Codex usado pelo robô está desatualizado (${version.stdout.trim()}) e não conhece este modelo. Atualize com: npm install -g @openai/codex@latest`
        : "A conta usada pelo robô não tem acesso ao modelo solicitado nesta execução.",
    };
  }
  // Sessao do Codex/ChatGPT revogada -> NAO adianta tentar de novo (precisa relogar).
  if (/token_revoked|refresh_token_invalidated|invalidated oauth token|refresh token was revoked|session has ended|log ?out and sign ?in again/i.test(combined)) {
    return { ok: false, authError: true, error: "Sessao do Codex expirou/foi revogada - rode 'codex login' de novo no PC do robo." };
  }

  let found = [];
  for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
  // DEDUP POR CAMINHO, obrigatorio: generatedImageDirs() devolve
  // [home/generated_images, home] e listPngs desce em generated_images nas DUAS
  // varreduras - a direta e a que parte de home. O mesmo arquivo entrava duas
  // vezes na lista. Isso era inofensivo quando o codigo so ordenava por mtime e
  // pegava o primeiro, mas fazia a checagem de ambiguidade abaixo acusar
  // "2 PNGs novos" com UM robo so rodando.
  const porCaminho = new Map();
  for (const f of found) porCaminho.set(f.path, f);
  found = [...porCaminho.values()];
  // So os PNGs que NASCERAM nesta geracao.
  found = found.filter((f) => !antes.has(f.path));
  // Com o id da sessao, so vale o PNG da pasta DESTA execucao. No perfil
  // compartilhado (Windows sem symlink) isso e obrigatorio: a pasta e a mesma
  // do Codex interativo e de outros robos do PC.
  if (sessionId) found = found.filter((f) => basename(dirname(f.path)).toLowerCase() === sessionId);
  else if (codexHomeMode() === "compartilhado") {
    return { ok: false, error: "Nao achei o 'session id' na saida do Codex - sem ele nao da pra saber qual PNG e desta geracao no perfil compartilhado. Atualize o Codex.", usage };
  }
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  // Mais de um PNG novo = nao da pra saber qual e o desta geracao. NUNCA chutar:
  // chutar e exatamente o que gravou foto de um cliente no produto de outro.
  // Falhar aqui devolve o slot pra fila e a proxima tentativa acerta.
  if (found.length > 1) {
    return {
      ok: false,
      error: `${found.length} PNGs novos apareceram durante esta geracao - nao da pra saber qual e o certo. Rode um robo por vez nesta maquina (ou feche a sessao interativa do Codex).`,
      usage,
    };
  }
  if (!found.length) {
    // A OpenAI recusou a geracao (politica de conteudo)? Frases tipicas do Codex.
    const blocked = /(rejeitad[ao]|bloquead[ao]).{0,40}seguran|sistema de seguran|n[ãa]o consegui gerar a imagem|rejected by.{0,30}(safety|policy)|content[\s_-]?policy|pol[íi]tica de conte[úu]do/i.test(combined);
    return {
      ok: false,
      blocked,
      error: blocked
        ? "Recusado pela politica de conteudo da OpenAI (produto licenciado/marca registrada)."
        : "nenhum PNG novo encontrado (image_gen pode nao ter rodado)",
      usage,
    };
  }
  return { ok: true, path: found[0].path, usage };
}
// Reenvia os mesmos bytes. O servidor identifica a entrega pela reivindicação.
export async function uploadWithRetry(send, wait, guarded = true) {
  for (let attempt = 0; ; attempt++) {
    let failure;
    try {
      const response = await send(AbortSignal.timeout(120000));
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok) return result;
      failure = new Error(result.error || "HTTP " + response.status);
      if (![408, 429, 500, 502, 503, 504].includes(response.status) || !guarded || attempt >= 2) {
        return { ...result, ok: false, status: response.status };
      }
    } catch (error) {
      failure = error;
    }
    if (!guarded || attempt >= 2) throw failure;
    const delay = [5000, 15000][attempt];
    console.warn("    " + failure.message + " — reenviando a mesma foto em " + delay/1000 + "s");
    await wait(delay);
  }
}
