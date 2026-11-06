#!/usr/bin/env tsx
// HARNESS (nao faz parte da feature): roda o pipeline REAL de um card 2/3
// (cena via OpenAI + compositor) e salva o PNG/JPEG p/ revisao visual.
// Precisa: OPENAI_BILLING_KEY + AI_API_KEY (diretor). Uso:
//   $env:OPENAI_BILLING_KEY="..."; $env:AI_API_KEY="..."; npx tsx scripts/validate-card-composite.ts `
//     --ref "https://url-da-foto.jpg" --title "Produto" --desc "descricao" [--slot 2|3]
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { generateOpenAiImage } from "../lib/openai-image";
import { modelForSlot, complexityForSlot } from "../lib/image-roles";
import { generateArtDirection } from "../lib/image-art-direction";
import { renderInfoCard } from "../lib/card-compositor";
import { imageBudget } from "../lib/image-budget";
// @ts-expect-error .mjs sem .d.mts
import { buildPrompt, IMAGE_SET } from "./image-prompt.mjs";

function arg(name: string, def = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

async function main() {
  const ref = arg("ref"), title = arg("title", "Produto"), desc = arg("desc", "");
  const slot = arg("slot", "2") === "3" ? "3-avaliacoes" : "2-especificacoes";
  const key = process.env.OPENAI_BILLING_KEY;
  if (!key || !/^https?:\/\//.test(ref)) { console.error("Defina OPENAI_BILLING_KEY e --ref <url>"); process.exit(1); }

  console.log("Diretor de arte...");
  const { artDirection } = await generateArtDirection({ title, desc, photoUrls: [ref] });
  const img = IMAGE_SET.find((i: { key: string }) => i.key === slot);
  // Este harness valida o modo COMPOSITE: a IA gera so a cena (sceneOnly) e o
  // codigo desenha o texto.
  const prompt = buildPrompt(img, { title, desc, imageCount: 1, target: "openai", sceneOnly: true });

  console.log("Gerando a CENA (OpenAI)...");
  const scene = await generateOpenAiImage({ apiKey: key, ...modelForSlot(slot), complexity: complexityForSlot(slot), prompt, referenceUrl: ref });

  console.log("Compondo o card...");
  const card = await renderInfoCard({ scene: scene.pngBytes, artDirection, slot, maxBytes: imageBudget("bling") });
  if (!card) { console.error("Compositor retornou null (sem dados p/ o card)."); process.exit(2); }

  const out = resolve(`./_validacao/card-composto-${slot}.${card.format === "jpeg" ? "jpg" : "png"}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, card.bytes);
  console.log(`OK -> ${out} (${card.width}x${card.height}, ${(card.bytes.byteLength / 1024).toFixed(0)} KB, ${card.format})`);
}
main().catch((e) => { console.error("FALHOU:", e?.message || e); process.exit(2); });
