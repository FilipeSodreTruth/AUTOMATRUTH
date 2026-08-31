// Execucao no Codex (image_gen). Os PROMPTS moram em image-prompt.mjs (fonte unica,
// usada tambem pelo worker de servidor). Re-exportados aqui para compatibilidade.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
export { IMAGE_SET, imageSetFor, buildPrompt, buildReferenceStylePrompt, commonRules, FIDELITY, FORBIDDEN_COPY, BRAND_STYLE, CATEGORY_AMBIANCE } from "./image-prompt.mjs";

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
export function isolateCodexHome(seed) {
  const real = process.env.CODEX_HOME || join(homedir(), ".codex");
  const marca = createHash("sha256").update(String(seed || "default")).digest("hex").slice(0, 10);
  const isolado = join(homedir(), `.codex-automatruth-${marca}`);
  mkdirSync(join(isolado, "generated_images"), { recursive: true });
  for (const nome of ["auth.json", "config.toml"]) {
    const origem = join(real, nome);
    const destino = join(isolado, nome);
    if (!existsSync(origem) || existsSync(destino)) continue;
    // Windows sem modo desenvolvedor nao cria symlink: cai pra copia. O login
    // ainda funciona; so o refresh deixa de ser compartilhado (ver acima).
    try { symlinkSync(origem, destino); }
    catch { try { copyFileSync(origem, destino); } catch { /* segue sem */ } }
  }
  process.env.CODEX_HOME = isolado;
  return isolado;
}

// POST com retry. A imagem JA foi gerada quando o upload acontece (90s de Codex,
// as vezes muito mais), entao perde-la por uma falha de rede transiente e caro:
// o slot volta pra fila e regenera tudo do zero. Caso real 2026-08-31:
// "✗ upload erro: fetch failed" depois de 945s de geracao.
//
// So re-tenta o que PODE melhorar: excecao do fetch (rede caiu, socket fechou,
// DNS) e respostas 429/5xx. 4xx e deterministico - payload invalido ou token
// vencido nao melhoram com insistencia, e re-tentar so atrasa o proximo slot.
export async function postComRetry(url, body, {
  tentativas = 3,
  esperaMs = 2000,
  fetchImpl = fetch,
  dormir = (ms) => new Promise((r) => setTimeout(r, ms)),
  aoTentarDeNovo = () => {},
} = {}) {
  let ultimoErro = null;
  for (let n = 1; n <= tentativas; n++) {
    if (n > 1) {
      aoTentarDeNovo(n, ultimoErro);
      await dormir(esperaMs * (n - 1)); // 0, 2s, 4s
    }
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 429 || res.status >= 500) {
        ultimoErro = `HTTP ${res.status}`;
        if (n < tentativas) continue;
      }
      return { res };
    } catch (e) {
      ultimoErro = e?.message || String(e);
      if (n >= tentativas) return { erro: ultimoErro };
    }
  }
  return { erro: ultimoErro };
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
export function latestSessionUsage(sinceMs) {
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
export function resolveCodexBin() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  if (process.platform !== "win32") return "codex";
  const dirs = [
    ...((process.env.PATH || "").split(delimiter).filter(Boolean)),
    join(homedir(), ".codex", "bin"),
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "codex") : "",
    process.env.APPDATA ? join(process.env.APPDATA, "npm") : "",
  ].filter(Boolean);
  for (const d of dirs) {
    const exe = join(d, "codex.exe");
    try { if (existsSync(exe)) return exe; } catch { /* ignora */ }
  }
  // Codex instalado via npm (so cria codex.cmd, sem codex.exe no PATH): o binario
  // NATIVO fica aninhado em
  //   <npm-global>/node_modules/@openai/codex/node_modules/@openai/codex-win32-*/vendor/<arch>/bin/codex.exe
  const npmGlobals = [
    process.env.APPDATA ? join(process.env.APPDATA, "npm") : "",
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "npm") : "",
    join(homedir(), "AppData", "Roaming", "npm"),
  ].filter(Boolean);
  for (const g of npmGlobals) {
    const platDir = join(g, "node_modules", "@openai", "codex", "node_modules", "@openai");
    let pkgs = [];
    try { pkgs = readdirSync(platDir, { withFileTypes: true }); } catch { continue; }
    for (const p of pkgs) {
      if (!p.isDirectory() || !p.name.startsWith("codex-win32-")) continue;
      const vendorDir = join(platDir, p.name, "vendor");
      let archs = [];
      try { archs = readdirSync(vendorDir, { withFileTypes: true }); } catch { continue; }
      for (const a of archs) {
        const exe = join(vendorDir, a.name, "bin", "codex.exe");
        try { if (existsSync(exe)) return exe; } catch { /* ignora */ }
      }
    }
  }
  return "codex"; // fallback: pode dar ENOENT -> a mensagem orienta a setar CODEX_BIN
}

// Roda o Codex para gerar UMA imagem e devolve o caminho do PNG mais novo + uso.
// O prompt vai pelo stdin (a flag --image e variadica e engoliria o prompt).
//
// Reasoning: na arquitetura hibrida o robo gera SO as 2 fotograficas (1/4), entao
// vale priorizar qualidade — usamos reasoning ALTO por padrao. Ajuste com
// CODEX_REASONING (minimal|low|medium|high) se quiser economizar janela de limite.
export function runCodexImage({
  images,
  prompt,
  codexBin = resolveCodexBin(),
  codexExtra = [
    "--dangerously-bypass-approvals-and-sandbox",
    "-c", `model_reasoning_effort="${process.env.CODEX_REASONING || "high"}"`,
    "-c", 'model_reasoning_summary="none"',
  ],
  // Piso de 60s so vale pro que vem do OPERADOR (env): protege de config errada
  // que cortaria toda geracao. Passado explicitamente (teste), vale o que veio.
  timeoutMs = Math.max(60_000, Number(process.env.CODEX_TIMEOUT_MS) || 480_000),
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
  // TETO DE TEMPO. Geracao normal leva 60-90s; ja apareceu uma de 945s (15,7 min,
  // caso real 2026-08-31). Isso nao e so lento: o app libera um slot preso em
  // "generating" depois de STALE_MS = 10 min (app/api/images/pending), entao uma
  // geracao mais longa que isso pode ser pega POR OUTRO ROBO enquanto esta ainda
  // roda - dois pagando pelo mesmo slot. O teto tem que ficar ABAIXO do STALE_MS.
  // Estourar o teto vira falha normal: o slot e liberado e a proxima rodada tenta
  // de novo, o que costuma sair mais barato que esperar 15 min.
  const res = spawnSync(codexBin, ["exec", ...codexExtra, "--image", ...absImages], {
    input: prompt,
    stdio: ["pipe", "pipe", "pipe"],
    encoding: "utf8",
    cwd: workDir,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
  });
  if (res.error?.code === "ETIMEDOUT" || res.signal === "SIGKILL") {
    return {
      ok: false,
      error: `a geracao passou de ${Math.round(timeoutMs / 60000)} min e foi interrompida (o app libera o slot em 10 min, entao esperar mais arrisca dois robos no mesmo slot). Ajuste CODEX_TIMEOUT_MS se precisar de mais tempo.`,
    };
  }
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.error) {
    const isEnoent = res.error.code === "ENOENT";
    const hint = isEnoent && process.platform === "win32"
      ? ` (nao achei o executavel "${codexBin}" — no Windows aponte CODEX_BIN para o codex.exe nativo, ex.: set CODEX_BIN=C:\\Users\\voce\\.codex\\bin\\codex.exe)`
      : "";
    return { ok: false, error: res.error.message + hint };
  }

  const combined = String(res.stdout || "") + "\n" + String(res.stderr || "");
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
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  // Mais de um PNG novo = nao da pra saber qual e o desta geracao. NUNCA chutar:
  // chutar e exatamente o que gravou foto de um cliente no produto de outro.
  // Falhar aqui devolve o slot pra fila e a proxima tentativa acerta.
  if (found.length > 1) {
    return {
      ok: false,
      error: `${found.length} PNGs novos apareceram durante esta geracao - nao da pra saber qual e o certo. Rode um robo por vez nesta maquina (ou feche a sessao interativa do Codex).`,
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
    };
  }
  return { ok: true, path: found[0].path, usage: latestSessionUsage(startMs) };
}
