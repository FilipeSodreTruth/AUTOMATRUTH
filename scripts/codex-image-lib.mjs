// Logica compartilhada de geracao de imagem com Codex (image_gen), usada pelo
// prototipo (codex-image-prototype.mjs) e pelo robo (codex-image-robot.mjs).
// Fonte unica dos prompts das 4 imagens do conjunto.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Blocos compartilhados por todas as imagens.
export const FIDELITY = [
  "Fidelidade obrigatoria ao produto (o produto das fotos e a referencia ABSOLUTA):",
  "- Mantenha exatamente o mesmo produto da(s) foto(s): mesma cor, formato, proporcao, material, textura, acabamento, embalagem, rotulo, tampa, acessorios reais e a mesma quantidade de itens.",
  "- Nao redesenhar, nao deformar, nao trocar cor, nao alterar rotulo, nao criar nova versao/variacao, nao criar logotipo falso e nao adicionar acessorios inexistentes.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
].join("\n");

// Palavras/elementos proibidos em qualquer texto da imagem (copy visual).
export const FORBIDDEN_COPY = [
  "Proibido em qualquer texto/elemento da imagem:",
  "- Preco, R$, $, desconto, % OFF, 'De/Por', frete gratis, brinde, oferta, promocao, 'so hoje', 'imperdivel', 'estoque limitado'.",
  "- 'Numero 1 do Brasil', 'aprovado por especialistas', 'resultado garantido', cura/trata/elimina.",
  "- Selo promocional, carimbo de oferta, qualquer informacao que nao veio da descricao.",
].join("\n");

export const COMMON_RULES = [
  "Regras gerais:",
  "- UMA unica imagem em formato 1:1 (quadrada), fotorrealista (high detail, sharp focus), com aparencia de anuncio premium de marketplace (Mercado Livre/Shopee/Amazon).",
  "- NUNCA juntar varias imagens: sem montagem, colagem, grade, carrossel, painel ou quatro quadrantes.",
  "- Produto e o protagonista absoluto; hierarquia visual produto -> contexto -> texto (quando houver).",
  "- Parece uma fotografia real, nao uma montagem digital. Lente 50mm (sem grande angular/distorcao).",
  "- Sem pessoas, rostos ou partes do corpo (exceto maos em contexto funcional, sem rosto). Sem logos de outras marcas nem produtos concorrentes.",
  "- Use a ferramenta built-in image_gen e SALVE o arquivo PNG gerado.",
].join("\n");

// Texto so nas imagens 2 e 3; sempre PT-BR correto, sans-serif moderna (Inter/Poppins/Montserrat), legivel, alto contraste.
const COPY_HINT_SPECS = [
  "Copy desta imagem (PT-BR correto, fonte sans-serif moderna):",
  "- 1 headline curta (max 6-8 palavras) que nomeia o BENEFICIO principal (nao o produto), deduzido do titulo/descricao.",
  "- 3 a 5 especificacoes reais da descricao (max ~5 palavras cada, sem ponto final, sem inventar). Icone simples opcional ao lado.",
  "- Texto na lateral (esq. ou dir.), nunca sobre o produto, com no minimo 10% de respiro. Bloco com fundo claro solido ou leve transparencia.",
].join("\n");

const COPY_HINT_REVIEWS = [
  "Copy desta imagem (PT-BR correto, fonte sans-serif moderna):",
  "- Headline: 'Clientes satisfeitos recomendam'.",
  "- 3 a 4 cards de avaliacao positivos e realistas (1-2 frases curtas cada), 4 ou 5 estrelas, com iniciais (ex.: J.S.) ou icone abstrato - NUNCA rosto, foto de pessoa ou avatar humano.",
  "- Avaliacoes genericas e criveis (ex.: 'Chegou bem embalado e funcionou de imediato', 'Pratico, bonito e facil de usar'). Sem exagero ('melhor do mundo'), sem dado tecnico inventado, sem promessa medica, sem preco.",
  "- Cards na lateral/parte inferior, ocupando no maximo 40% do quadro; produto sempre mais destacado.",
].join("\n");

// As 4 imagens do conjunto (espelha o padrao de criativos do cliente; baseado nos
// arquivos de direcao de cena, copy visual e modelos JSON).
export const IMAGE_SET = [
  {
    key: "1-fundo-branco",
    label: "Foto principal (fundo branco)",
    objective: [
      "Foto principal limpa de e-commerce. Fundo branco puro ou cinza muito claro, sem nenhum elemento adicional.",
      "Produto centralizado ocupando 60% a 80% do quadro. Angulo frontal ou 3/4 frontal (preferido), nunca de baixo (worm view) nem top-down extremo.",
      "Iluminacao softbox frontal/lateral suave, sombra natural e discreta sob o produto, sem reflexo excessivo nem sombra dura. Foco nitido em TODO o produto (sem desfoque).",
      "SEM texto, sem selo, sem grafismo. Mostrar apenas os itens reais do kit.",
    ].join(" "),
  },
  {
    key: "2-especificacoes",
    label: "Especificacoes e beneficios",
    objective: [
      "Imagem de especificacoes e beneficios. Produto em destaque ocupando 40% a 60% do quadro, com area lateral organizada para o texto.",
      "Angulo 3/4 frontal, luz principal suave a 45 graus, fundo claro para contraste com o texto, fundo levemente desfocado e produto em foco nitido.",
      "Usar APENAS dados reais da descricao - nao inventar especificacoes, medidas ou compatibilidade.",
      COPY_HINT_SPECS,
    ].join("\n"),
  },
  {
    key: "3-avaliacoes",
    label: "Prova social (avaliacoes)",
    objective: [
      "Imagem de prova social. Produto em destaque ocupando 30% a 50% do quadro, com cards de avaliacao ao lado/abaixo.",
      "Angulo 3/4 frontal, luz de estudio suave e neutra, cards com fundo claro para legibilidade, sem sombras pesadas.",
      COPY_HINT_REVIEWS,
    ].join("\n"),
  },
  {
    key: "4-ambientada",
    label: "Foto ambientada (lifestyle)",
    objective: [
      "Foto ambientada fotorrealista do produto em um ambiente real coerente com o uso (sem aparencia de montagem).",
      "Produto integrado ao ambiente ocupando 30% a 60% do quadro, em ESCALA REAL e proporcional aos objetos proximos (use objeto de referencia de escala quando ajudar: copo, celular, mao). Nunca gigante, nunca minusculo, nao deformar.",
      "Angulo 3/4 frontal, lente 50mm, luz natural (janela lateral/luz do dia) ou estudio suave coerente, sombras realistas, fundo com desfoque suave (bokeh leve).",
      "Ambiente neutro ou complementar a cor do produto (ex.: produto branco -> NAO usar fundo branco). Elementos de apoio discretos e fora de foco (superficie de madeira/marmore, planta, etc.), sem disputar atencao, sem logos de outras marcas, sem pessoas/rostos.",
      "SEM texto. Manter embalagem, rotulo, cor, textura, formato e proporcao 100% fieis a foto original.",
    ].join(" "),
  },
];

// Monta o prompt completo de uma das imagens do conjunto.
export function buildPrompt(img, { title = "Produto", desc = "", imageCount = 1 } = {}) {
  return [
    "Voce e um diretor de arte especialista em criativos de alta conversao para marketplace.",
    "Antes de compor, deduza do titulo/descricao: a categoria do produto, o beneficio principal e a persona compradora - e use isso para guiar a cena e a copy (sem escrever a analise, so aplicar).",
    "",
    `Objetivo desta imagem (${img.label}):`,
    img.objective,
    "",
    FIDELITY,
    "",
    COMMON_RULES,
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes (unica fonte de dados reais):",
    desc || "Nao informada",
    "",
    `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto.`,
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
