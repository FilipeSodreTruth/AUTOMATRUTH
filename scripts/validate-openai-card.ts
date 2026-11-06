#!/usr/bin/env tsx
// HARNESS DE VALIDACAO (Gate 2) — NAO faz parte da feature.
// Gera UM card de texto (2 ou 3) pela OpenAI Images API PAGA, a partir de 1 URL de
// referencia, e imprime os TOKENS reais + o custo estimado. NAO precisa do banco
// nem do app — so da chave paga. Use para conferir fidelidade, tokens e custo do modelo configurado.
//
// Precisa: OPENAI_BILLING_KEY no ambiente. Uso (PowerShell):
//   $env:OPENAI_BILLING_KEY="sk-..."; npx tsx scripts/validate-openai-card.ts `
//     --ref "https://http2.mlstatic.com/.../foto.jpg" `
//     --title "Nome do produto" --desc "descricao curta" [--slot 2|3] [--out ./_validacao/card.png]
//
// Referencia: --ref <url http(s)> OU --image <caminho de arquivo local>.
// Manda EXATAMENTE 1 referencia — mesmo invariante do worker.

import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { generateOpenAiImage } from "../lib/openai-image";
import { modelForSlot, complexityForSlot } from "../lib/image-roles";
import { estimateImageUsd, usdToBrl } from "../lib/image-cost";
// @ts-expect-error — .mjs sem .d.mts pareada; resolvido em runtime pelo tsx
import { buildPrompt, IMAGE_SET } from "./image-prompt.mjs";

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2);
    const n = argv[i + 1];
    if (n === undefined || n.startsWith("--")) out[k] = true;
    else { out[k] = n; i++; }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ref = String(args.ref || "");
  const title = String(args.title || "Produto");
  const desc = String(args.desc || "");
  const slot = String(args.slot || "2");
  const outPath = resolve(String(args.out || `./_validacao/card-${slot}.png`));
  const defaults = modelForSlot(slot === "3" ? "3-avaliacoes" : "2-especificacoes");
  const model = String(args.model || defaults.model);
  const quality = String(args.quality || defaults.quality);
  const brlPerUsd = Number(args["brl-per-usd"] || process.env.BRL_PER_USD || 5.5);

  const key = process.env.OPENAI_BILLING_KEY || "";
  if (!key) { console.error("ERRO: defina OPENAI_BILLING_KEY no ambiente."); process.exit(1); }

  // Referencia: arquivo LOCAL (--image) tem prioridade; senao URL (--ref).
  const imagePath = args.image ? resolve(String(args.image)) : "";
  let referenceUrl = ref;
  let fetchImpl: typeof fetch | undefined;
  if (imagePath) {
    if (!existsSync(imagePath)) { console.error(`ERRO: arquivo nao encontrado: ${imagePath}`); process.exit(1); }
    const bytes = readFileSync(imagePath);
    const ext = extname(imagePath).toLowerCase();
    const type = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const real = fetch;
    referenceUrl = "local://reference";
    // Intercepta SO a leitura da referencia; a chamada real da OpenAI passa direto.
    fetchImpl = (async (u: any, init?: any) =>
      String(u) === "local://reference"
        ? new Response(bytes, { status: 200, headers: { "content-type": type } })
        : real(u, init)) as typeof fetch;
    console.log(`Referencia LOCAL: ${imagePath}`);
  } else if (!/^https?:\/\//i.test(ref)) {
    console.error("ERRO: passe --ref com URL http(s) OU --image com caminho de foto local.");
    process.exit(1);
  }

  const img = IMAGE_SET.find((i: { key: string }) => i.key === (slot === "3" ? "3-avaliacoes" : "2-especificacoes"));
  const prompt = buildPrompt(img, { title, desc, imageCount: 1, target: "openai" });

  console.log(`Slot: ${img.key} | modelo: ${model}/${quality} | 1 referencia`);
  console.log("Gerando pela OpenAI (pago)...");
  const t0 = Date.now();
  const res = await generateOpenAiImage({ apiKey: key, model, quality, complexity: complexityForSlot(img.key), prompt, referenceUrl, fetchImpl });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, res.pngBytes);

  const estUsd = estimateImageUsd(model, quality, true);
  console.log(`\nOK em ${Math.round((Date.now() - t0) / 1000)}s -> ${outPath}`);
  console.log(`Tokens reais: total=${res.usage.total ?? "?"} input=${res.usage.input ?? "?"} output=${res.usage.output ?? "?"}`);
  console.log(`Custo ESTIMADO (tabela): ~$${estUsd.toFixed(4)}/card  (~R$${usdToBrl(estUsd, brlPerUsd).toFixed(3)})`);
  console.log(`Projecao 100 produtos (2 cards): ~R$${usdToBrl(estUsd * 200, brlPerUsd).toFixed(2)}`);
  console.log("\nConfira o custo REAL no painel de billing da OpenAI e compare com a estimativa.");
}

main().catch((e) => { console.error(`FALHOU: ${e?.message || e}` + (e?.status ? ` (status ${e.status})` : "")); process.exit(2); });
