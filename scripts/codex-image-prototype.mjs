#!/usr/bin/env node
// Prototipo do "robo" de geracao de imagem com Codex (roda na SUA maquina, onde
// o Codex CLI esta logado na conta ChatGPT). Objetivo: VALIDAR que o
// `codex exec` + image_gen gera a foto de marketplace a partir das fotos de
// referencia, e descobrir onde o PNG e salvo. Sem custo de API (usa a assinatura).
//
// Pre-requisitos: Codex CLI instalado e logado (`codex login`).
//
// Uso:
//   node scripts/codex-image-prototype.mjs \
//     --image ./ref1.jpg,./ref2.jpg \
//     --title "Fone Bluetooth TWS SoundMax" \
//     --desc "Bluetooth 5.3; ANC; IPX5; 6h+24h; drivers 13mm"
//
// Opcoes:
//   --image   caminho(s) da(s) foto(s) de referencia, separados por virgula (obrigatorio)
//   --title   titulo do produto
//   --desc    descricao/principais informacoes
//   --out     pasta de saida (padrao: ./codex-output)
//   --codex-args  args extras pro codex (padrao: "--full-auto"); ajuste conforme sua versao
//   --dry     so imprime o comando, nao executa
//
// Se a sua versao do Codex usar flags diferentes pra rodar ferramentas sem
// aprovacao, ajuste com --codex-args "..." e me mande a saida que a gente calibra.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename, resolve } from "node:path";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) { out[key] = true; }
      else { out[key] = next; i++; }
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const images = String(args.image || "").split(",").map((s) => s.trim()).filter(Boolean);
const title = String(args.title || "Produto");
const desc = String(args.desc || "");
const outDir = resolve(String(args.out || "./codex-output"));
const codexExtra = String(args["codex-args"] || "--dangerously-bypass-approvals-and-sandbox").split(" ").filter(Boolean);
const dry = Boolean(args.dry);

if (!images.length) {
  console.error("ERRO: informe ao menos uma foto de referencia com --image ./foto.jpg");
  process.exit(1);
}
for (const img of images) {
  if (!existsSync(img)) { console.error(`ERRO: imagem nao encontrada: ${img}`); process.exit(1); }
}

// Blocos compartilhados por todas as imagens (fidelidade + regras gerais).
const FIDELITY = [
  "Fidelidade obrigatoria ao produto:",
  "- Mantenha exatamente o mesmo produto da(s) foto(s) de referencia: mesma cor, formato, proporcao, material, textura, acabamento, embalagem, rotulo, tampa e a mesma quantidade de itens.",
  "- Nao redesenhar, nao deformar, nao trocar cor, nao alterar rotulo, nao criar nova versao e nao adicionar acessorios inexistentes.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
].join("\n");

const COMMON_RULES = [
  "Regras gerais:",
  "- Imagem individual em formato 1:1 (quadrada), fotorrealista, com aparencia de anuncio premium de marketplace (Mercado Livre, Shopee, Amazon).",
  "- NUNCA juntar varias imagens em uma so: sem montagem, colagem, grade, carrossel ou painel.",
  "- Sem preco, sem R$, sem desconto, sem % OFF, sem 'De/Por', sem selo promocional.",
  "- Use a ferramenta built-in image_gen e SALVE o arquivo PNG gerado.",
].join("\n");

// As 4 imagens do conjunto (espelha o padrao de criativos do cliente).
const IMAGE_SET = [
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
function buildPrompt(img) {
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
    `Fotos de referencia anexadas: ${images.length}. Use-as como referencia visual absoluta do produto.`,
  ].join("\n");
}

// Diretorios onde o Codex costuma salvar imagens geradas.
function generatedImageDirs() {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  return [join(home, "generated_images"), home];
}

function listPngs(dir, sinceMs, acc = []) {
  if (!existsSync(dir)) return acc;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = join(dir, e.name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (e.isDirectory()) {
      // evita varrer a arvore inteira do home; so dentro de generated_images
      if (dir.includes("generated_images") || e.name === "generated_images") listPngs(p, sinceMs, acc);
    } else if (/\.png$/i.test(e.name) && st.mtimeMs >= sinceMs) {
      acc.push({ path: p, mtimeMs: st.mtimeMs });
    }
  }
  return acc;
}

const codexBin = process.env.CODEX_BIN || "codex";
// IMPORTANTE: nesta versao do Codex (>=0.137) a flag --image e variadica e
// "engole" qualquer positional que venha depois (inclusive o prompt). Por isso
// o prompt vai pelo STDIN e o --image fica so com os arquivos.
const cmdArgs = ["exec", ...codexExtra, "--image", ...images];

console.log(`== Gerando ${IMAGE_SET.length} imagens para: ${title} ==`);
console.log("== Comando base ==", `echo "<prompt>" | ${[codexBin, ...cmdArgs].join(" ")}`);
console.log("== Fotos de referencia ==", images.join(", "));

if (dry) {
  for (const img of IMAGE_SET) console.log(`\n[${img.key}] ${img.label} (${buildPrompt(img).length} chars)`);
  console.log("\n(--dry) nao executado.");
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const results = [];

// Gera as 4 imagens, uma de cada vez (image_gen faz 1 imagem por chamada).
for (const img of IMAGE_SET) {
  console.log(`\n=== ${img.label} [${img.key}] - rodando Codex (10-40s)...`);
  const startMs = Date.now() - 2000; // margem
  const res = spawnSync(codexBin, cmdArgs, {
    input: buildPrompt(img), stdio: ["pipe", "inherit", "inherit"], encoding: "utf8",
  });

  if (res.error) {
    console.error(`ERRO ao chamar o Codex (${img.key}):`, res.error.message);
    results.push({ ...img, ok: false });
    continue;
  }

  // Procura o PNG mais novo criado depois do inicio desta imagem.
  let found = [];
  for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (!found.length) {
    console.log(`(${img.key}) nenhum PNG novo encontrado - image_gen pode nao ter rodado.`);
    results.push({ ...img, ok: false });
    continue;
  }

  const newest = found[0];
  const dest = join(outDir, `${img.key}.png`);
  copyFileSync(newest.path, dest);
  console.log(`✔ ${img.label}: ${dest}`);
  results.push({ ...img, ok: true, dest });
}

const okCount = results.filter((r) => r.ok).length;
console.log(`\n==== Resumo: ${okCount}/${IMAGE_SET.length} imagens em ${outDir} ====`);
for (const r of results) console.log(`  ${r.ok ? "✔" : "✗"} ${r.key}${r.ok ? "" : " (falhou)"}`);
process.exit(okCount === IMAGE_SET.length ? 0 : 2);
console.log(`(${found.length} PNG(s) novo(s) detectado(s))`);
