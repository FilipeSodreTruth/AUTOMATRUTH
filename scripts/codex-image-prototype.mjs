#!/usr/bin/env node
// Prototipo do gerador de imagem com Codex (roda na SUA maquina, com o Codex CLI
// logado). Gera o conjunto de 4 imagens de marketplace a partir de uma foto de
// referencia e salva tudo em ./codex-output. Sem custo de API (usa a assinatura).
//
// Pre-requisitos: Codex CLI instalado e logado (`codex login`).
//
// Uso:
//   node scripts/codex-image-prototype.mjs \
//     --image ./ref.png \
//     --title "Fone Bluetooth TWS" \
//     --desc "Bluetooth 5.3; cancelamento de ruido; a prova d'agua; 6h de bateria"
//
// Opcoes:
//   --image   caminho(s) da(s) foto(s) de referencia, separados por virgula (obrigatorio)
//   --title   titulo do produto
//   --desc    descricao/principais informacoes
//   --out     pasta de saida (padrao: ./codex-output)
//   --dry     so lista os prompts, nao executa

import { existsSync, mkdirSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { IMAGE_SET, buildPrompt, runCodexImage } from "./codex-image-lib.mjs";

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
const dry = Boolean(args.dry);

if (!images.length) {
  console.error("ERRO: informe ao menos uma foto de referencia com --image ./foto.png");
  process.exit(1);
}
for (const img of images) {
  if (!existsSync(img)) { console.error(`ERRO: imagem nao encontrada: ${img}`); process.exit(1); }
}

console.log(`== Gerando ${IMAGE_SET.length} imagens para: ${title} ==`);
console.log("== Fotos de referencia ==", images.join(", "));

if (dry) {
  for (const img of IMAGE_SET) console.log(`\n[${img.key}] ${img.label} (${buildPrompt(img, { title, desc, imageCount: images.length }).length} chars)`);
  console.log("\n(--dry) nao executado.");
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const results = [];

for (const img of IMAGE_SET) {
  console.log(`\n=== ${img.label} [${img.key}] - rodando Codex (10-40s)...`);
  const prompt = buildPrompt(img, { title, desc, imageCount: images.length });
  const t0 = Date.now();
  const gen = runCodexImage({ images, prompt });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (!gen.ok) {
    console.error(`✗ ${img.key}: ${gen.error}  (${secs}s)`);
    results.push({ ...img, ok: false, secs });
    continue;
  }
  const dest = join(outDir, `${img.key}.png`);
  copyFileSync(gen.path, dest);
  const t = gen.usage?.tokens;
  const tok = t?.total ?? null;
  console.log(`✔ ${img.label}: ${dest}  (${secs}s${t ? ` | tokens: ${t.total.toLocaleString("pt-BR")} - entrada ${t.input.toLocaleString("pt-BR")} / saida ${t.output.toLocaleString("pt-BR")}` : ""})`);
  results.push({ ...img, ok: true, dest, tokens: tok, secs });
}

const okCount = results.filter((r) => r.ok).length;
const totalTokens = results.reduce((sum, r) => sum + (r.tokens || 0), 0);
const totalSecs = results.reduce((sum, r) => sum + Number(r.secs || 0), 0).toFixed(1);
console.log(`\n==== Resumo: ${okCount}/${IMAGE_SET.length} imagens em ${outDir} ====`);
for (const r of results) console.log(`  ${r.ok ? "✔" : "✗"} ${r.key}${r.ok ? `  -  ${r.secs}s  -  ${(r.tokens || 0).toLocaleString("pt-BR")} tokens` : " (falhou)"}`);
console.log(`\nTOTAL: ${totalTokens.toLocaleString("pt-BR")} tokens e ${totalSecs}s em ${okCount} imagem(ns).`);
process.exit(okCount === IMAGE_SET.length ? 0 : 2);
