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
const codexExtra = String(args["codex-args"] || "--full-auto").split(" ").filter(Boolean);
const dry = Boolean(args.dry);

if (!images.length) {
  console.error("ERRO: informe ao menos uma foto de referencia com --image ./foto.jpg");
  process.exit(1);
}
for (const img of images) {
  if (!existsSync(img)) { console.error(`ERRO: imagem nao encontrada: ${img}`); process.exit(1); }
}

// Prompt de foto de marketplace (espelha o buildPhotoPrompt do app).
function buildPrompt() {
  return [
    "Gere UMA foto de marketplace para o produto abaixo usando as imagens de referencia anexadas.",
    "Use a ferramenta de geracao de imagem (image_gen) e SALVE o arquivo PNG gerado.",
    "",
    "Regras:",
    "- Use as fotos anexadas como referencia visual fiel do produto.",
    "- Nao altere marca, modelo, cor, formato ou detalhes que aparecem nas fotos.",
    "- Nao invente acessorios, embalagem, medidas, textos ou funcionalidades.",
    "- Imagem limpa e realista, fundo branco/neutro de e-commerce, produto centralizado.",
    "- Na duvida sobre um detalhe, mantenha fiel ao produto das fotos.",
    "",
    `Titulo: ${title}`,
    "Descricao:",
    desc || "Nao informada",
    "",
    `Fotos de referencia anexadas: ${images.length}.`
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
const cmdArgs = ["exec", ...codexExtra, "--image", images.join(","), buildPrompt()];

console.log("== Comando ==");
console.log([codexBin, ...cmdArgs.slice(0, -1), `"<prompt ${buildPrompt().length} chars>"`].join(" "));
console.log("== Fotos de referencia ==", images.join(", "));

if (dry) { console.log("\n(--dry) nao executado."); process.exit(0); }

const startMs = Date.now() - 2000; // margem
console.log("\nRodando Codex (pode levar 10-40s)...");
const res = spawnSync(codexBin, cmdArgs, { stdio: "inherit", encoding: "utf8" });

if (res.error) {
  console.error("\nERRO ao chamar o Codex:", res.error.message);
  console.error("Confira se o 'codex' esta no PATH e logado. Ajuste --codex-args se preciso.");
  process.exit(1);
}

// Procura PNGs novos criados depois do inicio.
let found = [];
for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
found.sort((a, b) => b.mtimeMs - a.mtimeMs);

if (!found.length) {
  console.log("\nNenhum PNG novo encontrado em ~/.codex/generated_images.");
  console.log("Pode ser que sua versao salve em outro lugar, ou o image_gen nao rodou.");
  console.log("Me manda a saida acima (o que o Codex respondeu) que a gente calibra o caminho.");
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const newest = found[0];
const dest = join(outDir, `gerada-${basename(newest.path)}`);
copyFileSync(newest.path, dest);
console.log(`\n✔ Imagem gerada: ${newest.path}`);
console.log(`✔ Copiada para: ${dest}`);
console.log(`(${found.length} PNG(s) novo(s) detectado(s))`);
