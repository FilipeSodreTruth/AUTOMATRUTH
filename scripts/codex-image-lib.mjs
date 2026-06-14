// Logica compartilhada de geracao de imagem com Codex (image_gen), usada pelo
// prototipo (codex-image-prototype.mjs) e pelo robo (codex-image-robot.mjs).
// Fonte unica dos prompts das 4 imagens do conjunto.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Blocos compartilhados por todas as imagens.
export const FIDELITY = [
  "Fidelidade obrigatoria ao produto:",
  "- Mantenha exatamente o mesmo produto da(s) foto(s) de referencia: mesma cor, formato, proporcao, material, textura, acabamento, embalagem, rotulo, tampa e a mesma quantidade de itens.",
  "- Nao redesenhar, nao deformar, nao trocar cor, nao alterar rotulo, nao criar nova versao e nao adicionar acessorios inexistentes.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
].join("\n");

export const COMMON_RULES = [
  "Regras gerais:",
  "- Imagem individual em formato 1:1 (quadrada), fotorrealista, com aparencia de anuncio premium de marketplace (Mercado Livre, Shopee, Amazon).",
  "- NUNCA juntar varias imagens em uma so: sem montagem, colagem, grade, carrossel ou painel.",
  "- Sem preco, sem R$, sem desconto, sem % OFF, sem 'De/Por', sem selo promocional.",
  "- Use a ferramenta built-in image_gen e SALVE o arquivo PNG gerado.",
].join("\n");

// As 4 imagens do conjunto (espelha o padrao de criativos do cliente).
export const IMAGE_SET = [
  {
    key: "1-fundo-branco",
    label: "Foto principal (fundo branco)",
    objective: "Foto principal de marketplace com fundo branco puro ou cinza muito claro. Produto centralizado, ocupando entre 60% e 80% do quadro. Sem texto e sem elementos adicionais. Enquadramento frontal ou 3/4 frontal, lente 50mm, foco nitido, iluminacao de estudio suave com sombras leves e realistas.",
  },
  {
    key: "2-especificacoes",
    label: "Especificacoes e beneficios",
    objective: "Imagem de especificacoes e beneficios com o produto em destaque e blocos limpos de informacao ao redor. Usar APENAS dados reais da descricao informada. Texto em portugues correto, frases curtas, icones simples, alto contraste, sem cobrir o produto. Nao inventar caracteristicas.",
  },
  {
    key: "3-avaliacoes",
    label: "Prova social (avaliacoes)",
    objective: "Imagem de prova social com cards de avaliacoes positivas em portugues. NAO usar rostos, fotos de clientes ou avatares humanos realistas. Usar estrelas, iniciais, circulos abstratos ou icones neutros. Produto em destaque, layout limpo e confiavel.",
  },
  {
    key: "4-ambientada",
    label: "Foto ambientada (lifestyle)",
    objective: "Foto ambientada realista mostrando o produto em um ambiente coerente de uso, em escala real e proporcional aos objetos proximos. Sem texto. Luz natural ou estudio suave. Manter embalagem, rotulo, cor, textura, formato e proporcao fieis a foto original.",
  },
];

// Monta o prompt completo de uma das imagens do conjunto.
export function buildPrompt(img, { title = "Produto", desc = "", imageCount = 1 } = {}) {
  return [
    "Voce e um diretor de arte especialista em criativos de alta conversao para marketplace.",
    "",
    "Objetivo desta imagem:",
    img.objective,
    "",
    FIDELITY,
    "",
    COMMON_RULES,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes:",
    desc || "Nao informada",
    "",
    `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual absoluta do produto.`,
  ].join("\n");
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
export function runCodexImage({
  images,
  prompt,
  codexBin = process.env.CODEX_BIN || "codex",
  codexExtra = ["--dangerously-bypass-approvals-and-sandbox"],
} = {}) {
  const startMs = Date.now() - 2000; // margem
  const res = spawnSync(codexBin, ["exec", ...codexExtra, "--image", ...images], {
    input: prompt,
    stdio: ["pipe", "inherit", "inherit"],
    encoding: "utf8",
  });
  if (res.error) return { ok: false, error: res.error.message };

  let found = [];
  for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!found.length) return { ok: false, error: "nenhum PNG novo encontrado (image_gen pode nao ter rodado)" };
  return { ok: true, path: found[0].path, usage: latestSessionUsage(startMs) };
}
