#!/usr/bin/env node
// Robo de imagens: pega produtos pendentes do app, gera as 4 imagens de
// marketplace no Codex (image_gen) e devolve cada uma pro app (Supabase Storage).
// Roda na maquina do cliente (onde o Codex CLI esta logado).
//
// Pre-requisitos: Codex CLI instalado e logado (`codex login`).
//
// Como obter o token: logado no app, abra no navegador
//   {BASE_URL}/api/images/robot-token
// (precisa de um projeto selecionado) e copie o campo "token".
//
// Uso:
//   node scripts/codex-image-robot.mjs \
//     --base-url https://automatruth-automatruth.wflubn.easypanel.host \
//     --token <robot-token> \
//     [--limit 1] [--dry]
//
// Ou via env: ROBOT_BASE_URL e ROBOT_TOKEN.
//
// Opcoes:
//   --base-url  URL do app (sem barra no fim)
//   --token     token do robo (de /api/images/robot-token)
//   --limit     processa no maximo N produtos (0 = todos; padrao 0)
//   --dry       lista os pendentes e nao gera nada

import { writeFileSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const baseUrl = String(args["base-url"] || process.env.ROBOT_BASE_URL || "").replace(/\/+$/, "");
const token = String(args.token || process.env.ROBOT_TOKEN || "");
const limit = Number(args.limit || 0);
const dry = Boolean(args.dry);

if (!baseUrl || !token) {
  console.error("ERRO: informe --base-url e --token (ou ROBOT_BASE_URL/ROBOT_TOKEN no ambiente).");
  console.error("Token: logado no app, abra {BASE_URL}/api/images/robot-token e copie o campo token.");
  process.exit(1);
}

const q = `token=${encodeURIComponent(token)}`;

// 1. Busca os produtos pendentes de imagem.
const pendRes = await fetch(`${baseUrl}/api/images/pending?${q}`);
const pend = await pendRes.json().catch(() => ({}));
if (!pendRes.ok || !pend.ok) {
  console.error(`ERRO ao buscar pendentes (${pendRes.status}): ${pend.error || "resposta invalida"}`);
  process.exit(2);
}

let products = pend.products || [];
if (limit > 0) products = products.slice(0, limit);
console.log(`${pend.count} produto(s) pendente(s); processando ${products.length}.`);

if (dry) {
  for (const p of products) console.log(`  - ${p.id} | ${p.title} | ref: ${p.refImageUrl}`);
  console.log("\n(--dry) nao gerou nada.");
  process.exit(0);
}

const tmp = mkdtempSync(join(tmpdir(), "codex-robot-"));
let okImages = 0;
let failImages = 0;

for (const product of products) {
  console.log(`\n=== Produto: ${product.title} (${product.id})`);

  // 2. Baixa a foto de referencia (foto principal do anuncio vinculado).
  const refPath = join(tmp, `${product.id}-ref.img`);
  try {
    const imgRes = await fetch(product.refImageUrl);
    if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status}`);
    writeFileSync(refPath, Buffer.from(await imgRes.arrayBuffer()));
  } catch (e) {
    console.error(`  ✗ falha ao baixar a foto de referencia: ${e.message} - pulando produto.`);
    continue;
  }

  // 3. Gera so os slots que faltam (retoma rodada interrompida) e devolve cada um.
  const wanted = Array.isArray(product.slots) && product.slots.length
    ? IMAGE_SET.filter((i) => product.slots.includes(i.key))
    : IMAGE_SET;
  console.log(`  (${wanted.length} de ${IMAGE_SET.length} slots a gerar)`);
  for (const img of wanted) {
    console.log(`  - ${img.label} [${img.key}] gerando...`);
    const prompt = buildPrompt(img, { title: product.title, desc: product.desc, imageCount: 1 });
    const gen = runCodexImage({ images: [refPath], prompt });
    if (!gen.ok) {
      console.error(`    ✗ geracao falhou: ${gen.error}`);
      failImages++;
      continue;
    }

    const imageBase64 = readFileSync(gen.path).toString("base64");
    try {
      const upRes = await fetch(`${baseUrl}/api/images/upload?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          slot: img.key,
          label: img.label,
          refImageUrl: product.refImageUrl,
          imageBase64,
          promptUsed: prompt.slice(0, 2000),
        }),
      });
      const upJson = await upRes.json().catch(() => ({}));
      if (upRes.ok && upJson.ok) {
        console.log(`    ✔ enviada: ${upJson.image?.publicUrl || "(ok)"}`);
        okImages++;
      } else {
        console.error(`    ✗ upload falhou (${upRes.status}): ${upJson.error || "resposta invalida"}`);
        failImages++;
      }
    } catch (e) {
      console.error(`    ✗ upload erro: ${e.message}`);
      failImages++;
    }
  }
}

console.log(`\n==== Concluido: ${okImages} imagem(ns) enviada(s), ${failImages} falha(s). ====`);
process.exit(failImages === 0 ? 0 : 2);
