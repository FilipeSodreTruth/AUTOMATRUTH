// Execucao no Codex (image_gen). Os PROMPTS moram em image-prompt.mjs (fonte unica,
// usada tambem pelo worker de servidor). Re-exportados aqui para compatibilidade.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
export { IMAGE_SET, buildPrompt, commonRules, FIDELITY, FORBIDDEN_COPY, BRAND_STYLE, CATEGORY_AMBIANCE } from "./image-prompt.mjs";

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

// Le a sessao do Codex mais nova (criada pela ultima geracao) e extrai os tokens
// gastos e o estado dos limites de taxa. Cada `codex exec` cria sua propria
// sessao, entao o total_token_usage dela e o custo daquela geracao.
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
          const m = statSync(p).mtimeMs;
          if (m >= sinceMs && (!newest || m > newest.m)) newest = { p, m };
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
  return {
    tokens: {
      total: usage.total_tokens || 0,
      input: usage.input_tokens || 0,
      output: usage.output_tokens || 0,
    },
    rateLimits: rate,
  };
}

// Roda o Codex para gerar UMA imagem e devolve o caminho do PNG mais novo + uso.
// O prompt vai pelo stdin (a flag --image e variadica e engoliria o prompt).
//
// IMPORTANTE p/ custo: gerar imagem NAO precisa de raciocinio pesado (a qualidade
// vem do modelo de imagem + prompt). Forcamos reasoning BAIXO e sem resumo de
// raciocinio, o que derruba MUITO o gasto de tokens vs. o "high" padrao. Ajuste
// com CODEX_REASONING (minimal|low|medium|high).
export function runCodexImage({
  images,
  prompt,
  codexBin = process.env.CODEX_BIN || "codex",
  codexExtra = [
    "--dangerously-bypass-approvals-and-sandbox",
    "-c", `model_reasoning_effort="${process.env.CODEX_REASONING || "low"}"`,
    "-c", 'model_reasoning_summary="none"',
  ],
} = {}) {
  const startMs = Date.now() - 2000; // margem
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
  const res = spawnSync(codexBin, ["exec", ...codexExtra, "--image", ...absImages], {
    input: prompt,
    stdio: ["pipe", "pipe", "inherit"],
    encoding: "utf8",
    cwd: workDir,
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.error) return { ok: false, error: res.error.message };

  let found = [];
  for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!found.length) {
    // A OpenAI recusou a geracao (politica de conteudo)? Frases tipicas do Codex.
    const out = String(res.stdout || "");
    const blocked = /(rejeitad[ao]|bloquead[ao]).{0,40}seguran|sistema de seguran|n[ãa]o consegui gerar a imagem|rejected by.{0,30}(safety|policy)|content[\s_-]?policy|pol[íi]tica de conte[úu]do/i.test(out);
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

// Caminho padrao do image_gen.py do Codex (mesmo do marketplace-creative-agent).
// IMAGEGEN_SCRIPT permite override explicito; fallback usa CODEX_HOME.
export function defaultImageGenScript() {
  return process.env.IMAGEGEN_SCRIPT
    || join(process.env.CODEX_HOME || join(homedir(), ".codex"), "skills", ".system", "imagegen", "scripts", "image_gen.py");
}

// Monta o comando `image_gen.py edit` (puro, testavel).
export function buildImageGenEditCommand({ images, prompt, model = "gpt-image-2", quality = "medium", size = "1024x1024", outPath, script, dryRun = false }) {
  const args = [
    script, "edit",
    "--model", model,
    "--size", size,
    "--quality", quality,
    "--background", "opaque",
    "--output-format", "png",
  ];
  if (dryRun) args.push("--dry-run");
  for (const img of images) args.push("--image", img);
  args.push("--prompt", prompt, "--out", outPath);
  return { bin: process.env.IMAGEGEN_PYTHON || "python", args };
}

// Executa o image_gen.py edit HERDANDO o ambiente (rota Codex, custo R$0).
// Diferente de runCodexImage, NAO ha sessao Codex => sem snapshot de rate-limit.
export function runImageGenLocal({ images, prompt, model = "gpt-image-2", quality = "medium", size = "1024x1024", outPath, script = defaultImageGenScript() }) {
  if (!existsSync(script)) {
    return { ok: false, error: `image_gen.py nao encontrado em ${script} (defina IMAGEGEN_SCRIPT/CODEX_HOME).` };
  }
  const { bin, args } = buildImageGenEditCommand({ images, prompt, model, quality, size, outPath, script });
  const res = spawnSync(bin, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  if (res.error) return { ok: false, error: res.error.message };
  if (res.status !== 0 || !existsSync(outPath)) {
    const out = `${res.stderr || ""}\n${res.stdout || ""}`;
    const blocked = /(rejeitad[ao]|bloquead[ao]).{0,40}seguran|safety|content[\s_-]?policy|pol[íi]tica de conte[úu]do/i.test(out);
    return { ok: false, blocked, error: (res.stderr || res.stdout || "Falha no image_gen edit.").trim().slice(0, 400) };
  }
  return { ok: true, path: outPath };
}
