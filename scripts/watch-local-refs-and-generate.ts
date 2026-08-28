// scripts/watch-local-refs-and-generate.ts
//
// Vigia uma pasta local de fotos de referencia (um arquivo por SKU, ex.:
// "1703.jpg") e, pra cada uma que aparecer, gera as 4 imagens do produto
// (Codex, local, gratis) direto a partir do arquivo local - sem depender do
// Storage do Supabase (que esta fora do ar) nem do fluxo normal do app
// (nao usa /api/images/pending nem upload). So processa produto que JA TEM
// titulo/descricao gerados (senao fica esperando e tenta de novo no proximo
// ciclo - assim da pra ir soltando foto antes mesmo de terminar a revisao).
//
// Uso:
//   npx tsx scripts/watch-local-refs-and-generate.ts \
//     --ref-dir "/caminho/fotos de referencia" \
//     --out-dir "/caminho/fotos geradas" \
//     [--interval 15] [--project cmslwiwyq0030zhukyb7sq6gs]
//
// Pra rodar 2 (ou mais) EM PARALELO sem duplicar trabalho - cada instancia so
// pega uma fatia fixa dos SKUs (o Codex/spawnSync bloqueia o processo, entao
// paralelismo real so rolando processos separados, nao promises):
//   ...mesmos args... --shard 0 --shard-total 2   (instancia 1)
//   ...mesmos args... --shard 1 --shard-total 2   (instancia 2)
import { existsSync, mkdirSync, readdirSync, copyFileSync } from "node:fs";
import { extname, join, basename } from "node:path";
// @ts-expect-error - lib JS sem .d.ts (mesmo padrao de scripts/codex-image-robot.mjs)
import { buildPrompt, imageSetFor, runCodexImage } from "./codex-image-lib.mjs";
import { prisma } from "../lib/prisma";

type ImageSlot = { key: string; label: string };
// Script standalone (nao usa /api/images/pending): conjunto do projeto nao
// esta disponivel aqui. imageSetFor(undefined) cai no padrao - comportamento
// de hoje, sem inventar busca ao banco.
const SLOTS: ImageSlot[] = imageSetFor(undefined);
console.warn(
  "[aviso] Script emergencial: gera SEMPRE o conjunto PADRAO (4 artes de sempre). " +
  "Projeto marcado como Roupa nao e respeitado aqui - use o robo normal (scripts/codex-image-robot.mjs)."
);

function parseArgs(argv: string[]) {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const refDir = String(args["ref-dir"] || "");
const outDir = String(args["out-dir"] || "");
const interval = Math.max(5, Number(args.interval || 15));
const projectId = String(args.project || "cmslwiwyq0030zhukyb7sq6gs");
const shard = Math.max(0, Number(args.shard || 0));
const shardTotal = Math.max(1, Number(args["shard-total"] || 1));

if (!refDir || !outDir) {
  console.error("ERRO: informe --ref-dir e --out-dir.");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
if (shardTotal > 1) console.log(`Fatia ${shard}/${shardTotal} - so processa SKUs cujo hash cai nesta fatia.`);

// Hash simples e estavel (mesmo SKU sempre cai na mesma fatia).
function shardOf(sku: string) {
  let h = 0;
  for (let i = 0; i < sku.length; i++) h = (h * 31 + sku.charCodeAt(i)) >>> 0;
  return h % shardTotal;
}

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const stamp = () => new Date().toLocaleTimeString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function stripHtml(html: string | null | undefined) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function slotDone(sku: string, slotKey: string) {
  return existsSync(join(outDir, sku, `${slotKey}.png`));
}

async function processSku(sku: string, refPath: string) {
  const missing = SLOTS.filter((i) => !slotDone(sku, i.key));
  if (!missing.length) return; // ja tem as 4

  const product = await prisma.productReview.findFirst({
    where: { projectId, sku },
    select: {
      id: true,
      originalName: true,
      brand: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } }
    }
  });
  if (!product) {
    console.log(`[${stamp()}] SKU ${sku}: nao achei produto com esse SKU no projeto - pulando.`);
    return;
  }
  const ai = product.aiGenerations[0];
  if (!ai?.titleSeo || !ai?.descriptionHtml) {
    console.log(`[${stamp()}] SKU ${sku}: ainda sem descricao gerada - aguardando.`);
    return;
  }

  console.log(`\n[${stamp()}] ${sku} - ${product.originalName}: gerando ${missing.length} slot(s)...`);
  const title = ai.titleSeo;
  const desc = stripHtml(ai.descriptionHtml).slice(0, 4000); // espelha text-image-worker.ts (ver comentario la)

  for (const img of missing) {
    console.log(`  - ${img.label} [${img.key}] gerando...`);
    const prompt = buildPrompt(img, { title, desc, imageCount: 1, artDirection: null, correction: "" });
    const genStart = Date.now();
    const gen = runCodexImage({ images: [refPath], prompt });
    const genSec = Math.round((Date.now() - genStart) / 1000);
    if (!gen.ok) {
      if (gen.authError) {
        console.error(`\n🔑 ${gen.error}`);
        console.error(`   No terminal:  codex logout && codex login   (depois reabra este comando).`);
        process.exit(2);
      }
      if (gen.blocked) {
        console.error(`    ⛔ bloqueado pela politica de conteudo da OpenAI apos ${genSec}s - pulando o resto deste produto.`);
        break;
      }
      console.error(`    ✗ falhou apos ${genSec}s: ${gen.error}`);
      continue;
    }
    const destDir = join(outDir, sku);
    mkdirSync(destDir, { recursive: true });
    const dest = join(destDir, `${img.key}.png`);
    copyFileSync(gen.path, dest);
    console.log(`    ✔ salva em ${genSec}s: ${dest}`);
  }
}

async function cycle(seen: Set<string>) {
  if (!existsSync(refDir)) return;
  const files = readdirSync(refDir).filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()));
  for (const file of files) {
    const sku = basename(file, extname(file)).trim();
    if (shardTotal > 1 && shardOf(sku) !== shard) continue; // e de outra instancia
    const key = `${sku}::${file}`;
    // "seen" so evita logar "aguardando descricao" toda hora pro mesmo arquivo
    // parado - mas sempre reavalia se o slot local ja existe (fonte de verdade).
    await processSku(sku, join(refDir, file));
    seen.add(key);
  }
}

async function main() {
  console.log(`Vigiando "${refDir}" a cada ${interval}s. Gerando em "${outDir}". Ctrl+C para parar.`);
  const seen = new Set<string>();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await cycle(seen);
    } catch (e) {
      console.error(`[${stamp()}] erro no ciclo: ${e instanceof Error ? e.message : e}`);
    }
    await sleep(interval * 1000);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
